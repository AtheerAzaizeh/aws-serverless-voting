const { mockClient } = require('aws-sdk-client-mock');
const { DynamoDBDocumentClient, ScanCommand } = require('@aws-sdk/lib-dynamodb');

const ddbMock = mockClient(DynamoDBDocumentClient);
process.env.TABLE_NAME = 'Counts';
const { handler } = require('../../lambdas/results/index.js');

beforeEach(() => ddbMock.reset());

test('returns every option, with 0 for options without votes', async () => {
  ddbMock.on(ScanCommand).resolves({ Items: [{ os: 'Linux', count: 5 }, { os: 'Mac', count: 2 }] });

  const res = await handler();

  expect(res.statusCode).toBe(200);
  expect(JSON.parse(res.body)).toEqual({ Linux: 5, Windows: 0, Mac: 2 });
});

test('ignores rows for unknown options', async () => {
  ddbMock.on(ScanCommand).resolves({ Items: [{ os: 'Solaris', count: 9 }] });
  const res = await handler();
  expect(JSON.parse(res.body)).toEqual({ Linux: 0, Windows: 0, Mac: 0 });
});
