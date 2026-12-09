// GET /results: current totals, so a dashboard opened mid-vote starts from the real numbers.
const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const { DynamoDBDocumentClient, ScanCommand } = require('@aws-sdk/lib-dynamodb');

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

exports.handler = async () => {
  const totals = { Linux: 0, Windows: 0, Mac: 0 };
  const { Items = [] } = await db.send(new ScanCommand({ TableName: process.env.TABLE_NAME }));
  for (const item of Items) {
    if (item.os in totals) totals[item.os] = Number(item.count) || 0;
  }

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    body: JSON.stringify(totals),
  };
};
