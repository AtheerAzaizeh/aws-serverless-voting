import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { VotingStack } from '../lib/voting-stack';

const synth = (context: Record<string, string> = {}) =>
  Template.fromStack(new VotingStack(new cdk.App({ context }), 'TestStack'));

const template = synth();

test('creates the tables, the queue with its dead-letter queue, and an Express workflow', () => {
  template.resourceCountIs('AWS::DynamoDB::Table', 3);
  template.resourceCountIs('AWS::SQS::Queue', 2);
  template.hasResourceProperties('AWS::SQS::Queue', {
    RedrivePolicy: { maxReceiveCount: 3, deadLetterTargetArn: Match.anyValue() },
  });
  template.hasResourceProperties('AWS::StepFunctions::StateMachine', { StateMachineType: 'EXPRESS' });
});

test.each([
  ['producer', 'QUEUE_URL'],
  ['processor', 'STATE_MACHINE_ARN'],
  ['broadcaster', 'WS_ENDPOINT'],
])('the %s Lambda runs on Node.js 22 and gets %s', (_name, variable) => {
  template.hasResourceProperties('AWS::Lambda::Function', {
    Runtime: 'nodejs22.x',
    Environment: { Variables: Match.objectLike({ [variable]: Match.anyValue() }) },
  });
});

test('SQS triggers the processor in batches with partial failure reporting', () => {
  template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
    BatchSize: 10,
    FunctionResponseTypes: ['ReportBatchItemFailures'],
  });
});

test('the vote counter escapes the reserved word "count"', () => {
  const machines = template.findResources('AWS::StepFunctions::StateMachine');
  const definition = JSON.stringify(Object.values(machines)[0]);
  expect(definition).toContain('ADD #count :inc');
});

test('the HTTP API exposes POST /vote and GET /results', () => {
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'POST /vote' });
  template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'GET /results' });
});

test('the alarm e-mail subscription is created only when an address is given', () => {
  template.resourceCountIs('AWS::SNS::Subscription', 0);
  synth({ alarmEmail: 'ops@example.com' }).hasResourceProperties('AWS::SNS::Subscription', {
    Protocol: 'email',
    Endpoint: 'ops@example.com',
  });
});
