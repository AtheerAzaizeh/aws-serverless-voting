import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as apigwv2_integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatch_actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as sns_subs from 'aws-cdk-lib/aws-sns-subscriptions';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import * as fs from 'fs';
import * as path from 'path';

export class VotingStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const runtime = lambda.Runtime.NODEJS_22_X;
    const lambdaDir = (name: string) => path.join(__dirname, '../lambdas', name);

    // --- 1. STORAGE LAYER (DynamoDB) ---
    const votersTable = new dynamodb.Table(this, 'VotersTable', {
      partitionKey: { name: 'deviceId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    const countsTable = new dynamodb.Table(this, 'CountsTable', {
      partitionKey: { name: 'os', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    
    const connectionsTable = new dynamodb.Table(this, 'ConnectionsTable', {
        partitionKey: { name: 'connectionId', type: dynamodb.AttributeType.STRING },
        billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
        timeToLiveAttribute: 'ttl',
        removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // --- 2. INGESTION LAYER (SQS & Alarm) ---
    // Messages that fail 3 times move here instead of blocking the queue
    const deadLetterQueue = new sqs.Queue(this, 'VoteDeadLetterQueue', {
        retentionPeriod: cdk.Duration.days(14),
    });

    const voteQueue = new sqs.Queue(this, 'VoteQueue', {
        visibilityTimeout: cdk.Duration.seconds(30),
        deadLetterQueue: { queue: deadLetterQueue, maxReceiveCount: 3 },
    });

    // Alarm e-mails go to the address passed with: cdk deploy -c alarmEmail=you@example.com
    const alarmTopic = new sns.Topic(this, 'HighLoadTopic');
    const alarmEmail = this.node.tryGetContext('alarmEmail');
    if (alarmEmail) {
        alarmTopic.addSubscription(new sns_subs.EmailSubscription(alarmEmail));
    }

    const queueAlarm = new cloudwatch.Alarm(this, 'QueueDepthAlarm', {
        metric: voteQueue.metricApproximateNumberOfMessagesVisible(),
        threshold: 1000,
        evaluationPeriods: 1,
        alarmDescription: 'SQS Backlog is high! System under heavy load.',
    });
    queueAlarm.addAlarmAction(new cloudwatch_actions.SnsAction(alarmTopic));

    // --- 3. ORCHESTRATION LAYER (Step Functions) ---
    const eventBus = new events.EventBus(this, 'VotingBus');

    const checkDuplicate = new tasks.DynamoPutItem(this, 'CheckFingerprint', {
        table: votersTable,
        item: {
            deviceId: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stringAt('$.deviceId')),
            ttl: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.ttl')) 
        },
        conditionExpression: 'attribute_not_exists(deviceId)',
        resultPath: sfn.JsonPath.DISCARD,
    });

    const updateCount = new tasks.DynamoUpdateItem(this, 'IncrementVote', {
        table: countsTable,
        key: { os: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stringAt('$.os')) },
        // "count" is a DynamoDB reserved word, so it needs an attribute name placeholder
        updateExpression: 'ADD #count :inc',
        expressionAttributeNames: { '#count': 'count' },
        expressionAttributeValues: { ':inc': tasks.DynamoAttributeValue.fromNumber(1) },
        resultPath: '$.updateResult',
    });

    const broadcastEvent = new tasks.EventBridgePutEvents(this, 'EmitUpdate', {
        entries: [{
            eventBus: eventBus,
            source: 'voting.system',
            detailType: 'VoteProcessed',
            detail: sfn.TaskInput.fromObject({
                os: sfn.JsonPath.stringAt('$.os'),
                timestamp: sfn.JsonPath.stringAt('$$.State.EnteredTime') 
            })
        }],
        resultPath: sfn.JsonPath.DISCARD,
    });

    const ignoreDuplicate = new sfn.Pass(this, 'IgnoreDuplicate');

    const chain = checkDuplicate
        .addCatch(ignoreDuplicate, { errors: ['DynamoDB.ConditionalCheckFailedException'] })
        .next(updateCount)
        .next(broadcastEvent);
    
    const stateMachine = new sfn.StateMachine(this, 'VoteLogic', {
        definitionBody: sfn.DefinitionBody.fromChainable(chain),
        stateMachineType: sfn.StateMachineType.EXPRESS,
    });

    // --- 4. PROCESSING LAYER (SQS -> Lambda -> Step Function) ---
    const processorLambda = new lambda.Function(this, 'VoteProcessor', {
        runtime,
        code: lambda.Code.fromAsset(lambdaDir('processor')),
        handler: 'index.handler',
        environment: { STATE_MACHINE_ARN: stateMachine.stateMachineArn }
    });
    
    stateMachine.grantStartExecution(processorLambda);
    processorLambda.addEventSource(new lambdaEventSources.SqsEventSource(voteQueue, {
        batchSize: 10,
        reportBatchItemFailures: true,   // retry only the messages that failed
    }));

    // --- 5. BROADCAST LAYER (WebSocket) ---
    const webSocketApi = new apigwv2.WebSocketApi(this, 'AdminWebSocket');
    const wsStage = new apigwv2.WebSocketStage(this, 'wsStage', {
        webSocketApi,
        stageName: 'prod',
        autoDeploy: true,
    });

    const wsConnectionLambda = new lambda.Function(this, 'WsConnectionHandler', {
        runtime,
        code: lambda.Code.fromAsset(lambdaDir('ws-connection')),
        handler: 'index.handler',
        environment: { TABLE_NAME: connectionsTable.tableName }
    });
    connectionsTable.grantReadWriteData(wsConnectionLambda);

    webSocketApi.addRoute('$connect', {
        integration: new apigwv2_integrations.WebSocketLambdaIntegration('ConnectInt', wsConnectionLambda)
    });
    webSocketApi.addRoute('$disconnect', {
        integration: new apigwv2_integrations.WebSocketLambdaIntegration('DisconnectInt', wsConnectionLambda)
    });

    const broadcasterLambda = new lambda.Function(this, 'Broadcaster', {
        runtime,
        code: lambda.Code.fromAsset(lambdaDir('broadcaster')),
        handler: 'index.handler',
        environment: { 
            TABLE_NAME: connectionsTable.tableName,
            WS_ENDPOINT: wsStage.callbackUrl 
        }
    });
    connectionsTable.grantReadWriteData(broadcasterLambda);   // write: remove closed connections
    webSocketApi.grantManageConnections(broadcasterLambda);

    new events.Rule(this, 'BroadcastRule', {
        eventBus: eventBus,
        eventPattern: { source: ['voting.system'] },
        targets: [new targets.LambdaFunction(broadcasterLambda)]
    });

    // --- 6. PUBLIC API (HTTP API -> SQS) ---
    const producerLambda = new lambda.Function(this, 'Producer', {
        runtime,
        code: lambda.Code.fromAsset(lambdaDir('producer')),
        handler: 'index.handler',
        environment: { QUEUE_URL: voteQueue.queueUrl }
    });
    voteQueue.grantSendMessages(producerLambda);

    const httpApi = new apigwv2.HttpApi(this, 'VoteApi', {
        corsPreflight: {
            allowOrigins: ['*'],
            allowMethods: [apigwv2.CorsHttpMethod.GET, apigwv2.CorsHttpMethod.POST],
            allowHeaders: ['Content-Type'], // Added explicitly just in case
        }
    });
    
    httpApi.addRoutes({
        path: '/vote',
        methods: [apigwv2.HttpMethod.POST],
        integration: new apigwv2_integrations.HttpLambdaIntegration('VoteInt', producerLambda),
    });

    // GET /results: current totals for the admin dashboard
    const resultsLambda = new lambda.Function(this, 'Results', {
        runtime,
        code: lambda.Code.fromAsset(lambdaDir('results')),
        handler: 'index.handler',
        environment: { TABLE_NAME: countsTable.tableName }
    });
    countsTable.grantReadData(resultsLambda);

    httpApi.addRoutes({
        path: '/results',
        methods: [apigwv2.HttpMethod.GET],
        integration: new apigwv2_integrations.HttpLambdaIntegration('ResultsInt', resultsLambda),
    });

    // --- 7. CONFIG & SECRETS ---
    new ssm.StringParameter(this, 'VoteApiUrlParam', {
        parameterName: '/voting-app/api-url',
        stringValue: httpApi.url!,
    });
    
    new secretsmanager.Secret(this, 'VotingSecret', {
        secretName: 'voting-app-secret',
        description: 'Placeholder secret for voting app', 
        generateSecretString: {
            secretStringTemplate: JSON.stringify({ username: 'admin' }),
            generateStringKey: 'password',
        },
    });

    // --- 8. FRONTEND HOSTING (S3 + CloudFront) ---
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
        removalPolicy: cdk.RemovalPolicy.DESTROY,
        autoDeleteObjects: true,
        websiteIndexDocument: 'index.html',
        publicReadAccess: false,
        blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
    });

    // CloudFront reads the private bucket through Origin Access Control (OAC)
    const distribution = new cloudfront.Distribution(this, 'SiteDistribution', {
        defaultBehavior: {
            origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
            viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        },
        defaultRootObject: 'index.html',
        errorResponses: [
            {
                httpStatus: 403,
                responseHttpStatus: 200,
                responsePagePath: '/index.html',
            },
            {
                httpStatus: 404,
                responseHttpStatus: 200,
                responsePagePath: '/index.html',
            },
        ],
    });
    
    // Upload the built frontend (frontend/dist) and invalidate the CloudFront cache.
    // The first deploy runs before the frontend is built, because the build needs the API URLs.
    const siteDir = path.join(__dirname, '../frontend/dist');
    if (fs.existsSync(path.join(siteDir, 'index.html'))) {
        new s3deploy.BucketDeployment(this, 'DeploySite', {
            sources: [s3deploy.Source.asset(siteDir)],
            destinationBucket: siteBucket,
            distribution,
            distributionPaths: ['/*'],
        });
    }

    // Outputs
    new cdk.CfnOutput(this, 'VoteApiUrl', { value: httpApi.url! });
    new cdk.CfnOutput(this, 'WebSocketUrl', { value: wsStage.url });
    new cdk.CfnOutput(this, 'SiteUrl', { value: distribution.distributionDomainName });
  }
}
