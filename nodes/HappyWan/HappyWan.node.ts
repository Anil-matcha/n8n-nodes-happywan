import {
  IExecuteFunctions,
  INodeExecutionData,
  INodePropertyOptions,
  ILoadOptionsFunctions,
  INodeType,
  INodeTypeDescription,
  NodeOperationError,
} from 'n8n-workflow';

import { getTaskResult, pollForResult, submitTask } from '../../utils/MuapiClient';

type Workflow = 'textToVideo' | 'imageToVideo' | 'referenceToVideo' | 'videoEdit';
type Provider = 'wan' | 'happyHorse' | 'happyWan';

interface EndpointDefinition {
  value: string;
  name: string;
  provider: Provider;
  workflow: Workflow;
  promptRequired: boolean;
}

const HAPPYWAN_MAX_REFERENCES = 50;
const HAPPYWAN_MAX_DURATION = 45;

const ENDPOINTS: EndpointDefinition[] = [
  { value: 'happywan-text-to-video', name: 'HappyWan — Text to Video', provider: 'happyWan', workflow: 'textToVideo', promptRequired: true },
  { value: 'happywan-image-to-video', name: 'HappyWan — Image to Video', provider: 'happyWan', workflow: 'imageToVideo', promptRequired: false },
  { value: 'happywan-reference-to-video', name: 'HappyWan — Reference to Video (up to 50 references)', provider: 'happyWan', workflow: 'referenceToVideo', promptRequired: true },
  { value: 'wan3.0-text-to-video', name: 'Wan 3.0 — Text to Video', provider: 'wan', workflow: 'textToVideo', promptRequired: true },
  { value: 'wan3.0-image-to-video', name: 'Wan 3.0 — Image to Video', provider: 'wan', workflow: 'imageToVideo', promptRequired: true },
  { value: 'wan3.0-reference-to-video', name: 'Wan 3.0 — Reference to Video', provider: 'wan', workflow: 'referenceToVideo', promptRequired: true },
  { value: 'happy-horse-1.1-text-to-video', name: 'HappyHorse 1.1 — Text to Video', provider: 'happyHorse', workflow: 'textToVideo', promptRequired: true },
  { value: 'happy-horse-1.1-image-to-video', name: 'HappyHorse 1.1 — Image to Video', provider: 'happyHorse', workflow: 'imageToVideo', promptRequired: false },
  { value: 'happy-horse-1.1-reference-to-video', name: 'HappyHorse 1.1 — Reference to Video', provider: 'happyHorse', workflow: 'referenceToVideo', promptRequired: true },
  { value: 'happy-horse-1.1-video-edit', name: 'HappyHorse 1.1 — Video Edit', provider: 'happyHorse', workflow: 'videoEdit', promptRequired: true },
];

const parseUrls = (value: unknown): string[] =>
  String(value ?? '')
    .split(/[\n,]/)
    .map((url) => url.trim())
    .filter(Boolean);

function buildPayload(ctx: IExecuteFunctions, itemIndex: number, definition: EndpointDefinition): Record<string, unknown> {
  const get = (name: string) => ctx.getNodeParameter(name, itemIndex);
  const prompt = String(get('prompt') ?? '').trim();
  if (definition.promptRequired && !prompt) {
    throw new NodeOperationError(ctx.getNode(), `A prompt is required for ${definition.name}.`, { itemIndex });
  }

  const resolution = String(get('resolution') ?? '720p');
  const duration = definition.workflow === 'videoEdit' ? undefined : Number(get('duration'));
  if (duration !== undefined && definition.provider === 'wan' && (duration < 2 || duration > 30)) {
    throw new NodeOperationError(ctx.getNode(), 'Wan 3.0 duration must be between 2 and 30 seconds.', { itemIndex });
  }
  if (duration !== undefined && definition.provider === 'happyWan' && (duration < 2 || duration > HAPPYWAN_MAX_DURATION)) {
    throw new NodeOperationError(ctx.getNode(), `HappyWan duration must be between 2 and ${HAPPYWAN_MAX_DURATION} seconds.`, { itemIndex });
  }
  if (duration !== undefined && definition.provider === 'happyHorse' && (duration < 3 || duration > 15)) {
    throw new NodeOperationError(ctx.getNode(), 'HappyHorse 1.1 duration must be between 3 and 15 seconds.', { itemIndex });
  }

  const payload: Record<string, unknown> = { resolution };
  if (definition.workflow !== 'videoEdit') {
    payload.aspect_ratio = get('aspectRatio');
    payload.duration = duration;
  }
  if (prompt) payload.prompt = prompt;

  if (definition.provider === 'wan') {
    payload.thinking_mode = get('thinkingMode');
    payload.enable_audio = get('enableAudio');
    payload.seed = get('wanSeed');
  } else if (definition.provider === 'happyWan') {
    payload.enable_audio = get('enableAudio');
    payload.seed = get('wanSeed');
  } else if (definition.workflow === 'referenceToVideo' || definition.workflow === 'videoEdit') {
    payload.seed = get('happyHorseSeed');
  }

  if (definition.workflow === 'imageToVideo') {
    const sourceImage = String(get('imageUrl') ?? '').trim();
    if (!sourceImage) {
      throw new NodeOperationError(ctx.getNode(), `An image URL is required for ${definition.name}.`, { itemIndex });
    }
    if (definition.provider === 'wan') {
      payload.image_url = sourceImage;
      const lastImage = String(get('lastImage') ?? '').trim();
      if (lastImage) payload.last_image = lastImage;
    } else {
      payload.images_list = [sourceImage];
    }
  }

  if (definition.workflow === 'referenceToVideo') {
    const images = parseUrls(get('referenceImages'));
    const videos = definition.provider === 'wan' ? parseUrls(get('referenceVideos')) : [];
    const audios = definition.provider === 'wan' ? parseUrls(get('referenceAudios')) : [];

    if (definition.provider === 'happyWan' && (images.length < 1 || images.length > HAPPYWAN_MAX_REFERENCES)) {
      throw new NodeOperationError(ctx.getNode(), `HappyWan Reference to Video requires 1 to ${HAPPYWAN_MAX_REFERENCES} reference URLs.`, { itemIndex });
    }
    if (definition.provider === 'happyHorse' && (images.length < 1 || images.length > 9)) {
      throw new NodeOperationError(ctx.getNode(), 'HappyHorse 1.1 Reference to Video requires 1 to 9 image URLs.', { itemIndex });
    }
    if (definition.provider === 'wan') {
      if (images.length > 10 || videos.length > 5 || audios.length > 5) {
        throw new NodeOperationError(ctx.getNode(), 'Wan 3.0 accepts up to 10 image, 5 video, and 5 audio references.', { itemIndex });
      }
      if (!images.length && !videos.length && !audios.length) {
        throw new NodeOperationError(ctx.getNode(), 'Add at least one reference image, video, or audio URL for Wan 3.0 Reference to Video.', { itemIndex });
      }
    }
    if (images.length) payload.images_list = images;
    if (videos.length) payload.videos_list = videos;
    if (audios.length) payload.audios_list = audios;
  }

  if (definition.workflow === 'videoEdit') {
    const videoUrl = String(get('videoUrl') ?? '').trim();
    if (!videoUrl) {
      throw new NodeOperationError(ctx.getNode(), 'A video URL is required for HappyHorse 1.1 Video Edit.', { itemIndex });
    }
    payload.video_url = videoUrl;
    const images = parseUrls(get('referenceImages'));
    if (images.length > 5) {
      throw new NodeOperationError(ctx.getNode(), 'HappyHorse 1.1 Video Edit accepts up to 5 reference images.', { itemIndex });
    }
    if (images.length) payload.images_list = images;
    payload.audio_setting = get('audioSetting');
  }

  return payload;
}

export class HappyWan implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'HappyWan',
    name: 'happyWan',
    icon: 'file:muapi-logo.svg',
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["endpoint"] || $parameter["operation"]}}',
    description: 'Generate videos with Wan 3.0 and HappyHorse 1.1 through MuAPI',
    defaults: { name: 'HappyWan' },
    inputs: ['main'],
    outputs: ['main'],
    credentials: [{ name: 'happyWanApi', required: true }],
    properties: [
      {
        displayName: 'Resource',
        name: 'resource',
        type: 'options',
        noDataExpression: true,
        options: [{ name: 'Video', value: 'video' }],
        default: 'video',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        options: [
          { name: 'Submit and Poll', value: 'submitAndPoll', description: 'Create a video task and wait for its result' },
          { name: 'Submit Task', value: 'submit', description: 'Create a task and return its request ID' },
          { name: 'Get Result', value: 'getResult', description: 'Check a task once' },
          { name: 'Wait for Result', value: 'waitForResult', description: 'Poll an existing task until it completes' },
        ],
        default: 'submitAndPoll',
      },
      {
        displayName: 'Endpoint',
        name: 'endpoint',
        type: 'options',
        options: ENDPOINTS.map(({ value, name }) => ({ value, name })),
        default: 'wan3.0-text-to-video',
        required: true,
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'] } },
      },
      {
        displayName: 'Prompt',
        name: 'prompt',
        type: 'string',
        typeOptions: { rows: 4 },
        default: '',
        description: 'Required for text-to-video, reference-to-video, and video edit. Optional for HappyHorse 1.1 image-to-video.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'] } },
      },
      {
        displayName: 'Image URL',
        name: 'imageUrl',
        type: 'string',
        default: '',
        required: true,
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: ['happywan-image-to-video', 'wan3.0-image-to-video', 'happy-horse-1.1-image-to-video'],
          },
        },
      },
      {
        displayName: 'Last Frame Image URL',
        name: 'lastImage',
        type: 'string',
        default: '',
        description: 'Optional end-frame guidance for Wan 3.0.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: ['wan3.0-image-to-video'] } },
      },
      {
        displayName: 'Video URL',
        name: 'videoUrl',
        type: 'string',
        default: '',
        required: true,
        description: 'Source video for HappyHorse 1.1 Video Edit.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: ['happy-horse-1.1-video-edit'] } },
      },
      {
        displayName: 'Reference Image URLs',
        name: 'referenceImages',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        description: 'Comma or newline separated URLs. Wan 3.0 accepts up to 10; HappyHorse 1.1 reference-to-video requires 1 to 9, video edit accepts up to 5.',
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: ['happywan-reference-to-video', 'wan3.0-reference-to-video', 'happy-horse-1.1-reference-to-video', 'happy-horse-1.1-video-edit'],
          },
        },
      },
      {
        displayName: 'Reference Video URLs',
        name: 'referenceVideos',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        description: 'Comma or newline separated URLs; Wan 3.0 supports up to 5.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: ['wan3.0-reference-to-video'] } },
      },
      {
        displayName: 'Reference Audio URLs',
        name: 'referenceAudios',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        description: 'Comma or newline separated URLs; Wan 3.0 supports up to 5.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: ['wan3.0-reference-to-video'] } },
      },
      {
        displayName: 'Resolution',
        name: 'resolution',
        type: 'options',
        typeOptions: { loadOptionsDependsOn: ['endpoint'], loadOptionsMethod: 'getResolutions' },
        default: '720p',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'] } },
      },
      {
        displayName: 'Aspect Ratio',
        name: 'aspectRatio',
        type: 'options',
        typeOptions: { loadOptionsDependsOn: ['endpoint'], loadOptionsMethod: 'getAspectRatios' },
        default: '16:9',
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: ENDPOINTS.filter(({ workflow }) => workflow !== 'videoEdit').map(({ value }) => value),
          },
        },
      },
      {
        displayName: 'Duration (seconds)',
        name: 'duration',
        type: 'number',
        typeOptions: { minValue: 2, maxValue: HAPPYWAN_MAX_DURATION },
        description: 'HappyWan supports up to 45 seconds, Wan 3.0 up to 30, HappyHorse 1.1 3 to 15.',
        default: 5,
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: ENDPOINTS.filter(({ workflow }) => workflow !== 'videoEdit').map(({ value }) => value),
          },
        },
      },
      {
        displayName: 'Thinking Mode',
        name: 'thinkingMode',
        type: 'boolean',
        default: false,
        description: 'Wan 3.0 only.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: ['wan3.0-text-to-video', 'wan3.0-image-to-video', 'wan3.0-reference-to-video'] } },
      },
      {
        displayName: 'Enable Audio',
        name: 'enableAudio',
        type: 'boolean',
        default: true,
        description: 'Include generated audio. HappyWan and Wan 3.0 only.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: ['happywan-text-to-video', 'happywan-image-to-video', 'happywan-reference-to-video', 'wan3.0-text-to-video', 'wan3.0-image-to-video', 'wan3.0-reference-to-video'] } },
      },
      {
        displayName: 'Seed',
        name: 'wanSeed',
        type: 'number',
        default: -1,
        description: 'Use -1 for a random seed.',
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: ['happywan-text-to-video', 'happywan-image-to-video', 'happywan-reference-to-video', 'wan3.0-text-to-video', 'wan3.0-image-to-video', 'wan3.0-reference-to-video'],
          },
        },
      },
      {
        displayName: 'Seed',
        name: 'happyHorseSeed',
        type: 'number',
        typeOptions: { minValue: 0 },
        default: 0,
        description: 'Optional random seed for HappyHorse 1.1 reference generation or video editing.',
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: ['happy-horse-1.1-reference-to-video', 'happy-horse-1.1-video-edit'],
          },
        },
      },
      {
        displayName: 'Audio Setting',
        name: 'audioSetting',
        type: 'options',
        options: [
          { name: 'Automatic', value: 'auto' },
          { name: 'Preserve Source Audio', value: 'origin' },
        ],
        default: 'auto',
        description: 'Audio handling for the edited video.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: ['happy-horse-1.1-video-edit'] } },
      },
      {
        displayName: 'Request ID',
        name: 'requestId',
        type: 'string',
        default: '',
        required: true,
        displayOptions: { show: { operation: ['getResult', 'waitForResult'] } },
      },
      {
        displayName: 'Options',
        name: 'options',
        type: 'collection',
        placeholder: 'Add Option',
        default: {},
        displayOptions: { show: { operation: ['submitAndPoll', 'waitForResult'] } },
        options: [
          { displayName: 'Max Wait Time (seconds)', name: 'maxWaitSeconds', type: 'number', default: 900 },
          { displayName: 'Poll Interval (seconds)', name: 'pollIntervalSeconds', type: 'number', default: 3 },
        ],
      },
    ],
  };

  methods = {
    loadOptions: {
      async getResolutions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const endpoint = String(this.getCurrentNodeParameter('endpoint') ?? 'wan3.0-text-to-video');
        const resolutions = endpoint.startsWith('happy-horse') || endpoint.startsWith('happywan') ? ['720p', '1080p'] : ['480p', '720p', '1080p'];
        return resolutions.map((resolution) => ({ name: resolution, value: resolution }));
      },
      async getAspectRatios(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const endpoint = String(this.getCurrentNodeParameter('endpoint') ?? 'wan3.0-text-to-video');
        const ratios = ['16:9', '9:16', '1:1', '4:3', '3:4'];
        if (!endpoint.startsWith('happy-horse') && !endpoint.startsWith('happywan')) ratios.unshift('adaptive');
        return ratios.map((ratio) => ({ name: ratio, value: ratio }));
      },
    },
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const credentials = await this.getCredentials('happyWanApi');
    const apiKey = credentials.apiKey as string;
    const returnData: INodeExecutionData[] = [];

    for (let i = 0; i < items.length; i++) {
      const operation = this.getNodeParameter('operation', i) as string;
      try {
        let result: Record<string, unknown>;
        if (operation === 'getResult' || operation === 'waitForResult') {
          const requestId = String(this.getNodeParameter('requestId', i)).trim();
          if (!requestId) throw new NodeOperationError(this.getNode(), 'Request ID is required.', { itemIndex: i });
          if (operation === 'waitForResult') {
            const options = this.getNodeParameter('options', i, {}) as { maxWaitSeconds?: number; pollIntervalSeconds?: number };
            result = await pollForResult(requestId, apiKey, {
              maxWaitMs: Math.max(1, options.maxWaitSeconds ?? 900) * 1000,
              pollIntervalMs: Math.max(0.1, options.pollIntervalSeconds ?? 3) * 1000,
            });
          } else {
            result = await getTaskResult(requestId, apiKey);
          }
        } else {
          const endpoint = String(this.getNodeParameter('endpoint', i));
          const definition = ENDPOINTS.find((candidate) => candidate.value === endpoint);
          if (!definition) throw new NodeOperationError(this.getNode(), `Unknown endpoint: ${endpoint}`, { itemIndex: i });
          const payload = buildPayload(this, i, definition);
          const submission = await submitTask(endpoint, payload, apiKey);
          if (operation === 'submit') {
            result = { ...submission, endpoint };
          } else {
            if (!submission.request_id) throw new Error('MuAPI did not return a request_id for the submitted task.');
            const options = this.getNodeParameter('options', i, {}) as { maxWaitSeconds?: number; pollIntervalSeconds?: number };
            const completed = await pollForResult(submission.request_id, apiKey, {
              maxWaitMs: Math.max(1, options.maxWaitSeconds ?? 900) * 1000,
              pollIntervalMs: Math.max(0.1, options.pollIntervalSeconds ?? 3) * 1000,
            });
            result = { ...completed, endpoint };
          }
        }
        returnData.push({ json: result, pairedItem: { item: i } });
      } catch (error) {
        if (this.continueOnFail()) {
          returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
        } else {
          throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
        }
      }
    }
    return [returnData];
  }
}
