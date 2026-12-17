import {
  IDataObject,
  IExecuteFunctions,
  INodeExecutionData,
  INodePropertyOptions,
  ILoadOptionsFunctions,
  INodeType,
  INodeTypeDescription,
  NodeOperationError,
} from 'n8n-workflow';

import { getTaskResult, pollForResult, submitTask } from '../../utils/MuapiClient';

type Workflow = 'textToVideo' | 'imageToVideo' | 'referenceToVideo' | 'videoEdit' | 'extend';
type Provider = 'wan' | 'happyHorse' | 'happyWan';

interface EndpointDefinition {
  value: string;
  name: string;
  provider: Provider;
  workflow: Workflow;
  promptRequired: boolean;
}

const HAPPYWAN_MAX_DURATION = 45;

const happyWanEndpoints = (prefix: string, label: string): EndpointDefinition[] => [
  { value: `${prefix}-text-to-video`, name: `${label} — Text to Video`, provider: 'happyWan', workflow: 'textToVideo', promptRequired: true },
  { value: `${prefix}-image-to-video`, name: `${label} — Image to Video`, provider: 'happyWan', workflow: 'imageToVideo', promptRequired: false },
  { value: `${prefix}-reference-to-video`, name: `${label} — Reference to Video`, provider: 'happyWan', workflow: 'referenceToVideo', promptRequired: true },
  { value: `${prefix}-video-edit`, name: `${label} — Video Edit`, provider: 'happyWan', workflow: 'videoEdit', promptRequired: true },
  { value: `${prefix}-extend`, name: `${label} — Extend Video`, provider: 'happyWan', workflow: 'extend', promptRequired: false },
];

// Standard, Prime (higher quality, 1.5x price) and Spicy (standard +15%) and Prime Spicy (Prime +15%) tiers share the same request schema.
const HAPPYWAN_ENDPOINTS: EndpointDefinition[] = [
  ...happyWanEndpoints('happywan', 'HappyWan'),
  ...happyWanEndpoints('happywan-prime', 'HappyWan Prime'),
  ...happyWanEndpoints('happywan-spicy', 'HappyWan Spicy'),
  ...happyWanEndpoints('happywan-prime-spicy', 'HappyWan Prime Spicy'),
];

const ENDPOINTS: EndpointDefinition[] = [
  ...HAPPYWAN_ENDPOINTS,
  { value: 'wan3.0-text-to-video', name: 'Wan 3.0 — Text to Video', provider: 'wan', workflow: 'textToVideo', promptRequired: true },
  { value: 'wan3.0-image-to-video', name: 'Wan 3.0 — Image to Video', provider: 'wan', workflow: 'imageToVideo', promptRequired: true },
  { value: 'wan3.0-reference-to-video', name: 'Wan 3.0 — Reference to Video', provider: 'wan', workflow: 'referenceToVideo', promptRequired: true },
  { value: 'happy-horse-1.1-text-to-video', name: 'HappyHorse 1.1 — Text to Video', provider: 'happyHorse', workflow: 'textToVideo', promptRequired: true },
  { value: 'happy-horse-1.1-image-to-video', name: 'HappyHorse 1.1 — Image to Video', provider: 'happyHorse', workflow: 'imageToVideo', promptRequired: false },
  { value: 'happy-horse-1.1-reference-to-video', name: 'HappyHorse 1.1 — Reference to Video', provider: 'happyHorse', workflow: 'referenceToVideo', promptRequired: true },
  { value: 'happy-horse-1.1-video-edit', name: 'HappyHorse 1.1 — Video Edit', provider: 'happyHorse', workflow: 'videoEdit', promptRequired: true },
];

// HappyWan Prime and Prime Spicy only: 4K output (SDR or HDR; HDR is 4K only and returns a 10-bit H.265 MP4).
const isPrimeEndpoint = (endpoint: string): boolean => endpoint.startsWith('happywan-prime');

const endpointsWhere = (predicate: (definition: EndpointDefinition) => boolean): string[] =>
  ENDPOINTS.filter(predicate).map(({ value }) => value);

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
  if (resolution === '4K' && !isPrimeEndpoint(definition.value)) {
    throw new NodeOperationError(ctx.getNode(), '4K is only available on HappyWan Prime and HappyWan Prime Spicy.', { itemIndex });
  }
  const hasDuration = definition.workflow !== 'videoEdit';
  const duration = hasDuration ? Number(get('duration')) : undefined;
  if (duration !== undefined && definition.provider === 'wan' && (duration < 2 || duration > 30)) {
    throw new NodeOperationError(ctx.getNode(), 'Wan 3.0 duration must be between 2 and 30 seconds.', { itemIndex });
  }
  if (duration !== undefined && definition.provider === 'happyWan' && duration !== -1 && (duration < 2 || duration > HAPPYWAN_MAX_DURATION)) {
    throw new NodeOperationError(ctx.getNode(), `HappyWan duration must be -1 (model chooses) or between 2 and ${HAPPYWAN_MAX_DURATION} seconds.`, { itemIndex });
  }
  if (duration !== undefined && definition.provider === 'happyHorse' && (duration < 3 || duration > 15)) {
    throw new NodeOperationError(ctx.getNode(), 'HappyHorse 1.1 duration must be between 3 and 15 seconds.', { itemIndex });
  }

  const payload: Record<string, unknown> = { resolution };
  if (hasDuration) payload.duration = duration;
  if (definition.provider === 'happyWan') {
    if (definition.workflow !== 'videoEdit' && definition.workflow !== 'extend') {
      payload.aspect_ratio = get(definition.workflow === 'textToVideo' ? 'aspectRatio' : 'aspectRatioAdaptive');
    }
    payload.audio = get('enableAudio');
  } else if (definition.workflow !== 'videoEdit') {
    payload.aspect_ratio = get('aspectRatio');
  }
  if (prompt) payload.prompt = prompt;
  if (isPrimeEndpoint(definition.value)) {
    const dynamicRange = resolution === '4K' ? String(get('dynamicRange') ?? 'sdr') : 'sdr';
    if (resolution === '4K') payload.dynamic_range = dynamicRange;
    const ratio = String(payload.aspect_ratio ?? '');
    if ((ratio === 'UHD' || ratio === 'DCI') && resolution !== '4K') {
      throw new NodeOperationError(ctx.getNode(), 'The UHD and DCI aspect ratios require 4K resolution.', { itemIndex });
    }
    if ((ratio === 'UHD' || ratio === 'DCI') && definition.workflow === 'imageToVideo') {
      throw new NodeOperationError(ctx.getNode(), 'First/last-frame image to video does not support UHD or DCI; use adaptive at 4K.', { itemIndex });
    }
  }

  if (definition.provider === 'wan') {
    payload.thinking_mode = get('thinkingMode');
    payload.enable_audio = get('enableAudio');
    payload.seed = get('wanSeed');
  } else if (definition.provider === 'happyHorse' && (definition.workflow === 'referenceToVideo' || definition.workflow === 'videoEdit')) {
    payload.seed = get('happyHorseSeed');
  }

  if (definition.workflow === 'imageToVideo') {
    const sourceImage = String(get('imageUrl') ?? '').trim();
    if (!sourceImage) {
      throw new NodeOperationError(ctx.getNode(), `An image URL is required for ${definition.name}.`, { itemIndex });
    }
    if (definition.provider === 'wan' || definition.provider === 'happyWan') {
      payload.image_url = sourceImage;
      const lastImage = String(get('lastImage') ?? '').trim();
      if (lastImage) payload.last_image = lastImage;
    } else {
      payload.images_list = [sourceImage];
    }
  }

  if (definition.workflow === 'referenceToVideo') {
    const images = parseUrls(get('referenceImages'));
    const multiModal = definition.provider === 'wan' || definition.provider === 'happyWan';
    const videos = multiModal ? parseUrls(get('referenceVideos')) : [];
    const audios = multiModal ? parseUrls(get('referenceAudios')) : [];

    if (definition.provider === 'happyHorse' && (images.length < 1 || images.length > 9)) {
      throw new NodeOperationError(ctx.getNode(), 'HappyHorse 1.1 Reference to Video requires 1 to 9 image URLs.', { itemIndex });
    }
    if (multiModal) {
      if (images.length > 10 || videos.length > 5 || audios.length > 5) {
        throw new NodeOperationError(ctx.getNode(), `${definition.name} accepts up to 10 image, 5 video, and 5 audio references.`, { itemIndex });
      }
      if (!images.length && !videos.length && !audios.length) {
        throw new NodeOperationError(ctx.getNode(), `Add at least one reference image, video, or audio URL for ${definition.name}.`, { itemIndex });
      }
    }
    if (images.length) payload.images_list = images;
    if (videos.length) payload.videos_list = videos;
    if (audios.length) payload.audios_list = audios;
  }

  if (definition.workflow === 'videoEdit' || definition.workflow === 'extend') {
    const videoUrl = String(get('videoUrl') ?? '').trim();
    if (!videoUrl) {
      throw new NodeOperationError(ctx.getNode(), `A video URL is required for ${definition.name}.`, { itemIndex });
    }
    payload.video_url = videoUrl;
    if (definition.provider === 'happyHorse') {
      const images = parseUrls(get('referenceImages'));
      if (images.length > 5) {
        throw new NodeOperationError(ctx.getNode(), 'HappyHorse 1.1 Video Edit accepts up to 5 reference images.', { itemIndex });
      }
      if (images.length) payload.images_list = images;
      payload.audio_setting = get('audioSetting');
    }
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
    description: 'Generate videos with HappyWan, HappyWan Prime, HappyWan Spicy, HappyWan Prime Spicy, Wan 3.0 and HappyHorse 1.1 through MuAPI',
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
        description: 'Required for text-to-video, reference-to-video, and video edit. Optional for image-to-video and HappyWan extend. In HappyWan reference-to-video, cite inputs as Image1, Video1, Audio1.',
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
            endpoint: endpointsWhere((d) => d.workflow === 'imageToVideo'),
          },
        },
      },
      {
        displayName: 'Last Frame Image URL',
        name: 'lastImage',
        type: 'string',
        default: '',
        description: 'Optional end-frame guidance for HappyWan and Wan 3.0.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: endpointsWhere((d) => d.workflow === 'imageToVideo' && d.provider !== 'happyHorse') } },
      },
      {
        displayName: 'Video URL',
        name: 'videoUrl',
        type: 'string',
        default: '',
        required: true,
        description: 'Source video for Video Edit or Extend.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: endpointsWhere((d) => d.workflow === 'videoEdit' || d.workflow === 'extend') } },
      },
      {
        displayName: 'Reference Image URLs',
        name: 'referenceImages',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        description: 'Comma or newline separated URLs. HappyWan and Wan 3.0 accept up to 10; HappyHorse 1.1 reference-to-video requires 1 to 9, HappyHorse video edit accepts up to 5. Cite as Image1, Image2... in the prompt.',
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: [...endpointsWhere((d) => d.workflow === 'referenceToVideo'), 'happy-horse-1.1-video-edit'],
          },
        },
      },
      {
        displayName: 'Reference Video URLs',
        name: 'referenceVideos',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        description: 'Comma or newline separated URLs; up to 5. Cite as Video1, Video2... in the prompt. Input-video seconds are billed on HappyWan.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: endpointsWhere((d) => d.workflow === 'referenceToVideo' && d.provider !== 'happyHorse') } },
      },
      {
        displayName: 'Reference Audio URLs',
        name: 'referenceAudios',
        type: 'string',
        typeOptions: { rows: 3 },
        default: '',
        description: 'Comma or newline separated URLs; up to 5. Cite as Audio1, Audio2... in the prompt.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: endpointsWhere((d) => d.workflow === 'referenceToVideo' && d.provider !== 'happyHorse') } },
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
        displayName: 'Dynamic Range',
        name: 'dynamicRange',
        type: 'options',
        options: [
          { name: 'SDR', value: 'sdr' },
          { name: 'HDR (10-bit H.265)', value: 'hdr' },
        ],
        default: 'sdr',
        description: '4K only: SDR, or HDR for a 10-bit H.265 MP4. Available on HappyWan Prime and Prime Spicy.',
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: endpointsWhere((d) => isPrimeEndpoint(d.value)),
            resolution: ['4K'],
          },
        },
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
            endpoint: endpointsWhere((d) => d.workflow !== 'videoEdit' && d.workflow !== 'extend' && !(d.provider === 'happyWan' && d.workflow !== 'textToVideo')),
          },
        },
      },
      {
        displayName: 'Aspect Ratio',
        name: 'aspectRatioAdaptive',
        type: 'options',
        typeOptions: { loadOptionsDependsOn: ['endpoint'], loadOptionsMethod: 'getAspectRatios' },
        default: 'adaptive',
        description: 'Adaptive follows the input media.',
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: endpointsWhere((d) => d.provider === 'happyWan' && (d.workflow === 'imageToVideo' || d.workflow === 'referenceToVideo')),
          },
        },
      },
      {
        displayName: 'Duration (seconds)',
        name: 'duration',
        type: 'number',
        typeOptions: { minValue: -1, maxValue: HAPPYWAN_MAX_DURATION },
        description: 'HappyWan: 2 to 45 seconds, or -1 to let the model choose. Wan 3.0: 2 to 30. HappyHorse 1.1: 3 to 15.',
        default: 5,
        displayOptions: {
          show: {
            operation: ['submitAndPoll', 'submit'],
            endpoint: endpointsWhere((d) => d.workflow !== 'videoEdit'),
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
        description: 'Include generated audio (free). HappyWan and Wan 3.0 only.',
        displayOptions: { show: { operation: ['submitAndPoll', 'submit'], endpoint: endpointsWhere((d) => d.provider !== 'happyHorse') } },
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
            endpoint: ['wan3.0-text-to-video', 'wan3.0-image-to-video', 'wan3.0-reference-to-video'],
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
        const resolutions = endpoint.startsWith('happy-horse') ? ['720p', '1080p'] : ['480p', '720p', '1080p'];
        if (isPrimeEndpoint(endpoint)) resolutions.push('4K');
        return resolutions.map((resolution) => ({ name: resolution, value: resolution }));
      },
      async getAspectRatios(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
        const endpoint = String(this.getCurrentNodeParameter('endpoint') ?? 'wan3.0-text-to-video');
        const ratios = ['16:9', '9:16', '1:1', '4:3', '3:4'];
        if (endpoint.startsWith('happywan')) ratios.unshift('adaptive', '21:9');
        else if (!endpoint.startsWith('happy-horse')) ratios.unshift('adaptive');
        if (isPrimeEndpoint(endpoint)) ratios.push('UHD', 'DCI');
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
        returnData.push({ json: result as IDataObject, pairedItem: { item: i } });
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
