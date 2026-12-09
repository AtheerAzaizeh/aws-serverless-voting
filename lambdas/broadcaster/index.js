// EventBridge "VoteProcessed" -> send { os, timestamp } to every connected dashboard.
// Connections that no longer exist (410 Gone) are removed from the table.
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');
const {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} = require('@aws-sdk/client-apigatewaymanagementapi');

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const ws = new ApiGatewayManagementApiClient({ endpoint: process.env.WS_ENDPOINT });

async function connectionIds() {
  const ids = [];
  let ExclusiveStartKey;
  do {
    const page = await db.send(new ScanCommand({
      TableName: process.env.TABLE_NAME,
      ProjectionExpression: 'connectionId',
      ExclusiveStartKey,
    }));
    for (const item of page.Items || []) ids.push(item.connectionId);
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return ids;
}

const isGone = (err) => err && (err.name === 'GoneException' || err.$metadata?.httpStatusCode === 410);

exports.handler = async (event) => {
  const message = JSON.stringify({ os: event.detail.os, timestamp: event.detail.timestamp });
  const ids = await connectionIds();
  let sent = 0;

  await Promise.all(ids.map(async (connectionId) => {
    try {
      await ws.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: message }));
      sent++;
    } catch (err) {
      if (isGone(err)) {
        await db.send(new DeleteCommand({ TableName: process.env.TABLE_NAME, Key: { connectionId } }));
      } else {
        console.error('Failed to send to', connectionId, err);
      }
    }
  }));

  return { connections: ids.length, sent };
};
