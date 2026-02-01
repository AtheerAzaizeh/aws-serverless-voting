# AWS Serverless Voting Application - Architecture Document

## Overview

A high-performance, real-time serverless voting application built on AWS. The system is designed to handle high traffic bursts while providing live updates to administrative dashboards via WebSockets.

## Architecture Diagram (Mermaid)

```mermaid
graph TD
    User((User)) -->|POST /vote| API[API Gateway - HTTP]
    API -->|Async| SQS[SQS Queue]
    SQS -->|Batch| Processor[Lambda - Processor]
    Processor -->|Trigger| SFN[Step Functions Workflow]

    subgraph "Logic & Storage"
        SFN -->|PutItem| DDB_Voters[(DynamoDB - Voters)]
        SFN -->|UpdateItem| DDB_Counts[(DynamoDB - Counts)]
        SFN -->|Emit| EB[EventBridge]
    end

    EB -->|Rule Match| Broadcaster[Lambda - Broadcaster]
    Broadcaster -->|Push| WS[API Gateway - WebSocket]
    WS -->|Real-time| Admin((Admin Dashboard))

    subgraph "WebSocket State"
        WS -->|Connect/Disconnect| WS_Handler[Lambda - WS Handler]
        WS_Handler <--> DDB_Conn[(DynamoDB - Connections)]
    end

    subgraph "Frontend"
        S3[S3 Bucket - Hosting] <--> CF[CloudFront Distribution]
        CF --> User
        CF --> Admin
    end
```

## Component Details

### 1. Ingestion Layer

- **API Gateway (HTTP)**: Provides a low-latency endpoint for users to cast votes. Returns `202 Accepted` immediately.
- **SQS**: Buffers incoming votes to protect downstream resources during spikes.

### 2. Processing Layer

- **Lambda (Processor)**: Polling SQS in batches. Injects runtime data (TTL, etc.) and triggers the orchestration workflow.
- **Step Functions (Express)**: Orchestrates the atomic logic:
  1.  **Duplicate Check**: Ensures device-level idempotency using DynamoDB conditional writes.
  2.  **Vote Increment**: Updates the global tally in the `CountsTable`.
  3.  **Broadcast Event**: Emits a `VoteProcessed` event to EventBridge.

### 3. Real-Time Layer

- **API Gateway (WebSocket)**: Maintains persistent connections with administrative clients.
- **DynamoDB (Connections)**: Stores active `connectionId`s with a 2-hour TTL for auto-cleanup.
- **Lambda (Broadcaster)**: Triggered by EventBridge; pushes the latest OS results to all connected admins.

### 4. Hosting Layer

- **S3 + CloudFront**: Serves the React (MUI) frontend. Configured with custom error responses (403/404 -> index.html) to support client-side SPA routing.

## Security Considerations

- **OAC (Origin Access Control)**: Restricts S3 access exclusively to CloudFront.
- **IAM Policies**: Principle of least privilege applied to all Lambda roles.
- **DDoS Protection**: SQS buffering and CloudFront's global edge network.

## Deployment Instructions

1.  **Prerequisites**: AWS CLI and CDK CLI installed and configured.
2.  **Bootstrap**: `cdk bootstrap` (one-time).
3.  **Deploy**: Run `./deploy-all.sh`. This script handles:
    - Stack deployment.
    - Capturing API/WS URLs.
    - Injecting configuration into the frontend.
    - Building and uploading web assets.
