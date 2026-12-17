# n8n-nodes-happywan — HappyWan 1.0 API (Happy-Wan 1.0 API) n8n Node

> **HappyWan 1.0 API (also written Happy-Wan 1.0 API, HappyWan API or Happy Wan 1.0 API) is available now on MuAPI** with 20 dedicated endpoints (**HappyWan**, **HappyWan Prime**, **HappyWan Spicy** and **HappyWan Prime Spicy**: text-to-video, image-to-video, reference-to-video, video edit and extend; **clips up to 45 seconds**), alongside the **Wan 3.0** and **HappyHorse 1.1** model families it builds on. Get a key at [muapi.ai/access-keys](https://muapi.ai/access-keys); see the [HappyWan API page](https://muapi.ai/happywan) and the [MuAPI n8n docs](https://muapi.ai/docs/n8n).

n8n community node for generating videos with HappyWan, Wan 3.0 and HappyHorse 1.1 through [MuAPI](https://muapi.ai). The node supports asynchronous submit-and-poll generation and separate task submission and result polling operations.

## Related Projects

- [HappyWan 1.0 API (Happy-Wan 1.0 API) on MuAPI](https://muapi.ai/happywan) — HappyWan, HappyWan Prime and HappyWan Spicy (text, image, reference to video, video edit, extend; 45-second clips), Wan 3.0 and HappyHorse 1.1.
- [HappyWan Spicy API](https://muapi.ai/happywan-spicy) — high-intensity Wan 3.0 Spicy tier.
- [HappyWan-API](https://github.com/Anil-matcha/HappyWan-API) — Python client and cURL examples for text, image and reference to video.
- [happywan-comfyui](https://github.com/Anil-matcha/happywan-comfyui) — HappyWan-API ComfyUI nodes.
- [happywan-mcp](https://github.com/Anil-matcha/happywan-mcp) — HappyWan MCP server.

## Operations

| Operation | What it does |
| --- | --- |
| Submit and Poll | Submits a generation request, polls until it completes, and returns the task result. |
| Submit Task | Submits a request and returns the `request_id` for a later workflow step. |
| Get Result | Retrieves a task's current result once using its `request_id`. |
| Wait for Result | Polls an existing task until it completes or times out. |

### Model endpoints

| Model | Workflow | MuAPI endpoint |
| --- | --- | --- |
| HappyWan | Text to Video | `happywan-text-to-video` |
| HappyWan | Image to Video | `happywan-image-to-video` |
| HappyWan | Reference to Video | `happywan-reference-to-video` |
| HappyWan | Video Edit | `happywan-video-edit` |
| HappyWan | Extend Video | `happywan-extend` |
| HappyWan Prime | Text to Video | `happywan-prime-text-to-video` |
| HappyWan Prime | Image to Video | `happywan-prime-image-to-video` |
| HappyWan Prime | Reference to Video | `happywan-prime-reference-to-video` |
| HappyWan Prime | Video Edit | `happywan-prime-video-edit` |
| HappyWan Prime | Extend Video | `happywan-prime-extend` |
| HappyWan Spicy | Text to Video | `happywan-spicy-text-to-video` |
| HappyWan Spicy | Image to Video | `happywan-spicy-image-to-video` |
| HappyWan Spicy | Reference to Video | `happywan-spicy-reference-to-video` |
| HappyWan Spicy | Video Edit | `happywan-spicy-video-edit` |
| HappyWan Spicy | Extend Video | `happywan-spicy-extend` |
| HappyWan Prime Spicy | Text to Video | `happywan-prime-spicy-text-to-video` |
| HappyWan Prime Spicy | Image to Video | `happywan-prime-spicy-image-to-video` |
| HappyWan Prime Spicy | Reference to Video | `happywan-prime-spicy-reference-to-video` |
| HappyWan Prime Spicy | Video Edit | `happywan-prime-spicy-video-edit` |
| HappyWan Prime Spicy | Extend Video | `happywan-prime-spicy-extend` |
| Wan 3.0 | Text to Video | `wan3.0-text-to-video` |
| Wan 3.0 | Image to Video | `wan3.0-image-to-video` |
| Wan 3.0 | Reference to Video | `wan3.0-reference-to-video` |
| HappyHorse 1.1 | Text to Video | `happy-horse-1.1-text-to-video` |
| HappyHorse 1.1 | Image to Video | `happy-horse-1.1-image-to-video` |
| HappyHorse 1.1 | Reference to Video | `happy-horse-1.1-reference-to-video` |
| HappyHorse 1.1 | Video Edit | `happy-horse-1.1-video-edit` |

**4K SDR and HDR (HappyWan Prime and Prime Spicy only):** on the `happywan-prime-*` and `happywan-prime-spicy-*` operations, `Resolution` also offers `4K`, which reveals a `Dynamic Range` option (`SDR` or `HDR`; HDR is 4K only and returns a 10-bit H.265 MP4). At 4K, text-to-video and reference-to-video also offer the `UHD` (3840x2160) and `DCI` (4096x2160) aspect ratios; use `adaptive` for first/last-frame image to video. 4K costs $0.55 / $0.633 per second (SDR / HDR) on Prime and $0.6325 / $0.728 on Prime Spicy. Standard and Spicy stay at 480p-1080p.

### HappyWan, HappyWan Prime and HappyWan Spicy

HappyWan has Standard, Prime, Spicy and Prime Spicy tiers, exposed as separate endpoints in the **Endpoint** dropdown (`happywan-*`, `happywan-prime-*`, `happywan-spicy-*` and `happywan-prime-spicy-*`); all use the same request fields.

- **Text to Video**: `prompt` (required), `aspect_ratio` (adaptive, 21:9, 16:9, 4:3, 1:1, 3:4, 9:16; default 16:9), `duration`.
- **Image to Video**: `image_url` (required, first frame), optional `last_image`, optional `prompt`, `aspect_ratio` (default adaptive), `duration`.
- **Reference to Video**: `prompt` (required) plus at least one of up to 10 images (`images_list`), 5 videos (`videos_list`) and 5 audios (`audios_list`). Cite them in the prompt as Image1, Video1, Audio1. `aspect_ratio` defaults to adaptive.
- **Video Edit**: `prompt` and `video_url` (both required). No duration or aspect ratio.
- **Extend Video**: `video_url` (required), optional `prompt`, `duration`.

All HappyWan endpoints also accept `resolution` (480p, 720p, 1080p; default 720p) and `audio` (default true, free). `duration` is 2 to 45 seconds, or -1 to let the model choose (Video Edit has no duration).

Pricing per billed second: Standard $0.05 / $0.10 / $0.20 at 480p / 720p / 1080p; Prime $0.075 / $0.15 / $0.30; Spicy $0.0575 / $0.115 / $0.23 (15% above Standard); Prime Spicy $0.08625 / $0.1725 / $0.345 (15% above Prime). Video Edit, Extend and Reference to Video with input videos also bill the input-video seconds.

Wan 3.0 reference generation accepts up to 10 image, 5 video, and 5 audio URLs. HappyHorse 1.1 reference generation takes 1–9 image URLs. Image, video and audio URLs must be publicly accessible by MuAPI.

## Installation

In n8n, go to **Settings → Community Nodes → Install** and enter `n8n-nodes-happywan`.

Or build from source:

```bash
npm install
npm run build
```

Add a **HappyWan API** credential with your MuAPI API key. Requests authenticate with the `x-api-key` header. Create a key at [muapi.ai/access-keys](https://muapi.ai/access-keys).

## Polling options

**Submit and Poll** and **Wait for Result** expose a maximum wait time (default 900 seconds) and poll interval (default 3 seconds). A failed or timed-out task raises an n8n node error, or returns an error item when **Continue On Fail** is enabled.

## API references

- [HappyWan API](https://muapi.ai/happywan)
- [Wan 3.0 API](https://muapi.ai/wan-3)
- [Wan 3.0 Text to Video](https://muapi.ai/playground/wan3.0-text-to-video/api)
- [Wan 3.0 Image to Video](https://muapi.ai/playground/wan3.0-image-to-video/api)
- [Wan 3.0 Reference to Video](https://muapi.ai/playground/wan3.0-reference-to-video/api)
- [HappyHorse 1.1 Text to Video](https://muapi.ai/playground/happy-horse-1.1-text-to-video/api)
- [HappyHorse 1.1 Image to Video](https://muapi.ai/playground/happy-horse-1.1-image-to-video/api)
- [HappyHorse 1.1 Reference to Video](https://muapi.ai/playground/happy-horse-1.1-reference-to-video/api)
- [HappyHorse 1.1 Video Edit](https://muapi.ai/playground/happy-horse-1.1-video-edit/api)
- [MuAPI API keys](https://muapi.ai/access-keys)

## HappyWan Spicy & Uncensored HappyWan API (Happy-Wan Spicy)

Looking for an **uncensored HappyWan API** or **HappyWan Spicy API**? On MuAPI, "Spicy" is the high-intensity tier: bolder contrast, stronger motion and more dramatic scenes. The Spicy tier for the HappyWan workflow is **Wan 3.0 Spicy**, live now with text, image and reference inputs (HappyHorse 1.1 has no Spicy tier):

| Endpoint | Input |
| --- | --- |
| `wan3.0-spicy-text-to-video` | Text prompt |
| `wan3.0-spicy-image-to-video` | Start image + prompt |
| `wan3.0-spicy-reference-to-video` | Reference images / videos / audio + prompt |

The routes are the same MuAPI submit-and-poll flow as the standard endpoints; only the model route changes. The nodes/tools in this package cover HappyWan, HappyWan Prime, HappyWan Spicy, Wan 3.0 and HappyHorse 1.1 routes (not the Wan 3.0 Spicy routes); for Wan 3.0 Spicy use the routes above directly or the [HappyWan-API Python client](https://github.com/Anil-matcha/HappyWan-API). Details: [Wan Spicy API on MuAPI](https://muapi.ai/wan-spicy).

> **Content policy:** Spicy is a separate model tier, not a moderation bypass and not an anything-goes endpoint. Output must comply with MuAPI's terms and applicable law. Do not generate content involving minors, non-consensual imagery or other prohibited material.

<sub>Keywords: HappyWan API, Happy-Wan API, HappyWan Spicy, uncensored HappyWan, uncensored Happy-Wan API, spicy AI video API, uncensored AI video generator API.</sub>

## License

MIT

<sub>Keywords: HappyWan 1.0 API, Happy-Wan 1.0 API, Happy Wan 1.0 API, HappyWan 1.0, Happy-Wan 1.0, HappyWan API, Happy-Wan API.</sub>
