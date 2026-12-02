import { ICredentialType, INodeProperties } from 'n8n-workflow';

export class HappyWanApi implements ICredentialType {
  name = 'happyWanApi';
  displayName = 'HappyWan API';
  documentationUrl = 'https://muapi.ai/access-keys';
  properties: INodeProperties[] = [
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
    },
  ];
}
