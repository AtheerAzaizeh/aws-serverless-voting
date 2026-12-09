// WebSocket $connect / $disconnect: keep the list of connected admin dashboards.
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, PutCommand, DeleteCommand } = require('@aws-sdk/lib-dynamodb');

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const CONNECTION_TTL_SECONDS = 2 * 60 * 60;   // forgotten connections expire after 2 hours

exports.handler = async (event) => {
  const { routeKey, connectionId } = event.requestContext;

  if (routeKey === '$connect') {
    await db.send(new PutCommand({
      TableName: process.env.TABLE_NAME,
      Item: { connectionId, ttl: Math.floor(Date.now() / 1000) + CONNECTION_TTL_SECONDS },
    }));
  } else if (routeKey === '$disconnect') {
    await db.send(new DeleteCommand({
      TableName: process.env.TABLE_NAME,
      Key: { connectionId },
    }));
  }

  return { statusCode: 200 };
};
