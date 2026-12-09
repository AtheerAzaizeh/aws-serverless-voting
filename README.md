# AWS Serverless Voting

A real-time voting application built only from serverless AWS services and deployed as code with the **AWS CDK (TypeScript)**. Visitors vote for their operating system (Linux, Windows or Mac), each device counts once, and an admin dashboard shows the results live over WebSockets.

Votes are accepted asynchronously (HTTP API → SQS → Lambda → Step Functions), so a burst of traffic is buffered instead of overloading the database.

## Architecture

```mermaid
graph TD
    User((Voter)) -->|POST /vote| API[API Gateway HTTP API]
    API --> Producer[Lambda: producer]
    Producer --> SQS[SQS queue]
    SQS -.->|after 3 failures| DLQ[Dead-letter queue]
    SQS -->|batches of 10| Processor[Lambda: processor]
    Processor --> SFN[Step Functions Express workflow]
    SFN -->|conditional put| Voters[(DynamoDB: voters)]
    SFN -->|ADD 1| Counts[(DynamoDB: counts)]
    SFN -->|VoteProcessed| EB[EventBridge]
    EB --> Broadcaster[Lambda: broadcaster]
    Broadcaster -->|push| WS[API Gateway WebSocket API]
    WS --> Admin((Admin dashboard))
    WS -->|connect / disconnect| WsHandler[Lambda: ws-connection]
    WsHandler <--> Connections[(DynamoDB: connections)]
    Admin -->|GET /results| API
    API --> Results[Lambda: results]
    Results --> Counts
    SQS -->|over 1,000 waiting| Alarm[CloudWatch alarm] --> SNS[SNS e-mail]
    CF[CloudFront] --> S3[S3: React frontend]
```

## How a vote is processed

1. The browser creates a device fingerprint with FingerprintJS and sends `POST /vote` with `{ "os": "Linux", "deviceId": "..." }`.
2. The **producer** Lambda validates the body and puts the vote on SQS. It answers `202 Accepted` immediately.
3. The **processor** Lambda reads up to 10 messages at a time and starts one Express workflow per vote. It reports failures per message, so SQS retries only those; after 3 failures a message moves to the dead-letter queue.
4. The **Step Functions** workflow:
   1. writes the device to the voters table with `attribute_not_exists(deviceId)`; a duplicate stops here,
   2. adds 1 to the option's total in the counts table,
   3. publishes a `VoteProcessed` event to EventBridge.
5. An EventBridge rule runs the **broadcaster** Lambda, which sends `{ os, timestamp }` to every open WebSocket connection and removes connections that have closed.
6. The **admin dashboard** loads the current totals from `GET /results`, then adds each live update to its chart.

## AWS services

| Service | Use |
| --- | --- |
| API Gateway | HTTP API (`POST /vote`, `GET /results`) and WebSocket API for the dashboard |
| Lambda | Five Node.js 22 functions in [`lambdas/`](lambdas) |
| SQS | Vote buffer with a dead-letter queue |
| Step Functions | Express workflow: duplicate check, count, event |
| DynamoDB | Voters (30-day TTL), counts, WebSocket connections (2-hour TTL) |
| EventBridge | Custom bus that connects the workflow to the broadcaster |
| CloudWatch and SNS | Alarm when more than 1,000 votes wait in the queue |
| S3 and CloudFront | Private bucket served through Origin Access Control |
| SSM Parameter Store, Secrets Manager | Stores the API URL; holds a generated admin secret that the code does not read yet |

## Repository structure

```text
bin/project.ts            CDK app entry point
lib/voting-stack.ts       The whole infrastructure as one CDK stack
lambdas/                  producer, processor, ws-connection, broadcaster, results
frontend/                 React (Vite, MUI, Chart.js): vote page and admin dashboard
scripts/generate-config.js  Writes frontend/.env.local from the deploy outputs
deploy-all.sh             Deploys the stack, builds the frontend, deploys it
test/                     Unit tests for the Lambdas and CDK assertions for the stack
AWS_Architecture_Document.md  Design document
```

## Deploy

Requirements: Node.js 20 or later, AWS credentials configured, and `npx cdk bootstrap` run once per account and region.

```bash
npm install
ALARM_EMAIL=you@example.com ./deploy-all.sh   # ALARM_EMAIL is optional
```

The script deploys the infrastructure, writes the API and WebSocket URLs into `frontend/.env.local`, builds the frontend, and deploys again to upload it and invalidate the CloudFront cache. It prints the site URL at the end. The vote page is at `/`, the dashboard at `/admin`.

Remove everything with `npx cdk destroy`.

## Tests

```bash
npm test
```

24 tests: the Lambda handlers run against a mocked AWS SDK (`aws-sdk-client-mock`), and CDK assertions check the generated CloudFormation template (tables, dead-letter queue, Express workflow, routes, runtimes, the alarm subscription).

## Design notes

- **One vote per device, safely retried.** The device ID is the key of a conditional write, so a message delivered twice by SQS, or a double click, is counted once.
- **Back-pressure.** The HTTP API only queues votes; the processor drains the queue at its own pace.
- **Push, not polling.** Dashboards receive each vote over WebSockets; connections are stored in DynamoDB and expire after 2 hours if a disconnect is missed.
- **Limits.** A browser fingerprint can be reset by a determined user, and `GET /results` is public.
