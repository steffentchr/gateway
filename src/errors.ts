// An error the user or the MCP client caused and can fix; its message is shown to them as is.
export class GatewayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GatewayError';
  }
}

export class NotFoundError extends GatewayError {}
