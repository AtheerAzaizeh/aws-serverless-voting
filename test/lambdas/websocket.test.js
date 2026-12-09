const { mockClient } = require('aws-sdk-client-mock');
const { DynamoDBDocumentClient, PutCommand, DeleteCommand, ScanCommand } = require('@aws-sdk/lib-dynamodb');
const {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} = require('@aws-sdk/client-apigatewaymanagementapi');

const ddbMock = mockClient(DynamoDBDocumentClient);
const wsMock = mockClient(ApiGatewayManagementApiClient);
process.env.TABLE_NAME = 'Connections';
process.env.WS_ENDPOINT = 'https://abc123.execute-api.us-east-1.amazonaws.com/prod';

const connection = require('../../lambdas/ws-connection/index.js');
const broadcaster = require('../../lambdas/broadcaster/index.js');

beforeEach(() => {
  ddbMock.reset();
  wsMock.reset();
});

describe('ws-connection', () => {
  test('$connect stores the connection with a 2-hour TTL', async () => {
    ddbMock.on(PutCommand).resolves({});
    const before = Math.floor(Date.now() / 1000);

    const res = await connection.handler({ requestContext: { routeKey: '$connect', connectionId: 'c1' } });

    expect(res.statusCode).toBe(200);
    const item = ddbMock.commandCalls(PutCommand)[0].args[0].input.Item;
    expect(item.connectionId).toBe('c1');
    expect(item.ttl).toBeGreaterThanOrEqual(before + 2 * 60 * 60);
  });

  test('$disconnect deletes the connection', async () => {
    ddbMock.on(DeleteCommand).resolves({});
    await connection.handler({ requestContext: { routeKey: '$disconnect', connectionId: 'c1' } });
    expect(ddbMock.commandCalls(DeleteCommand)[0].args[0].input).toEqual({
      TableName: 'Connections',
      Key: { connectionId: 'c1' },
    });
  });
});

describe('broadcaster', () => {
  const event = { detail: { os: 'Windows', timestamp: '2026-01-01T12:00:00.000Z' } };

  test('sends the vote to every dashboard and removes closed connections', async () => {
    ddbMock.on(ScanCommand).resolves({ Items: [{ connectionId: 'open' }, { connectionId: 'closed' }] });
    ddbMock.on(DeleteCommand).resolves({});
    const gone = Object.assign(new Error('Gone'), { name: 'GoneException', $metadata: { httpStatusCode: 410 } });
    wsMock
      .on(PostToConnectionCommand, { ConnectionId: 'open' }).resolves({})
      .on(PostToConnectionCommand, { ConnectionId: 'closed' }).rejects(gone);

    const res = await broadcaster.handler(event);

    expect(res).toEqual({ connections: 2, sent: 1 });
    const sent = wsMock.commandCalls(PostToConnectionCommand).map((c) => c.args[0].input);
    expect(JSON.parse(sent[0].Data)).toEqual(event.detail);
    expect(ddbMock.commandCalls(DeleteCommand).map((c) => c.args[0].input.Key)).toEqual([{ connectionId: 'closed' }]);
  });

  test('reads every page of the connections table', async () => {
    ddbMock.on(ScanCommand)
      .resolvesOnce({ Items: [{ connectionId: 'a' }], LastEvaluatedKey: { connectionId: 'a' } })
      .resolvesOnce({ Items: [{ connectionId: 'b' }] });
    wsMock.on(PostToConnectionCommand).resolves({});

    const res = await broadcaster.handler(event);

    expect(res).toEqual({ connections: 2, sent: 2 });
    expect(ddbMock.commandCalls(ScanCommand)[1].args[0].input.ExclusiveStartKey).toEqual({ connectionId: 'a' });
  });
});
