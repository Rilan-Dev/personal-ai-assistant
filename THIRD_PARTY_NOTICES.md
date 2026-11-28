# Third-party notices

## OpenHands Canvas

Nexa's collapsible tool activity grouping adapts the two-event consecutive-action grouping and stable group identity behavior from OpenHands Canvas `src/components/conversation-events/chat/group-events.ts` at commit `72ff38c3b27ad92ad13e829d64db40bab85bf545`. The adaptation is in `apps/mobile/src/components/ToolActivityTimeline.tsx`; it keeps in-flight and failed steps visible and renders only ACA's sanitized activity labels.

The original source is available at [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands/tree/72ff38c3b27ad92ad13e829d64db40bab85bf545/src/components/conversation-events/chat/group-events.ts).

## OpenCode

Nexa's compact tool-activity row adapts OpenCode's distinct-tool/count summary pattern from `packages/session-ui/src/tools/context-group-label.ts` at commit `ddb3817e3c94afd6257d6f7ad50db389f3f83f49`. Nexa uses only ACA's sanitized display labels; the model's arguments and tool results remain hidden. The implementation is in `apps/mobile/src/components/ToolActivityTimeline.tsx`.

The original source is available at [OpenCode](https://github.com/anomalyco/opencode/tree/ddb3817e3c94afd6257d6f7ad50db389f3f83f49/packages/session-ui/src/tools/context-group-label.ts).

## DeepSeek Harness

Nexa's isolated elapsed-time clock adapts the running-turn status behavior from `packages/client/ui-chat/src/client/chat/RunningStatus.tsx` and its duration formatting from `packages/client/ui-chat/src/client/chat/message-chrome.ts` at commit `2e39e70496aa02986ca6a820c5d497e816b69d7e`. Nexa keeps its React Native presentation and uses the ACA server's persisted start time for background runs. The clock updates independently from the transcript and is hidden from accessibility announcements so each second is not spoken.

The original sources are available at [DeepSeek Harness RunningStatus.tsx](https://github.com/deepseek-ai/deepseek-harness/tree/2e39e70496aa02986ca6a820c5d497e816b69d7e/packages/client/ui-chat/src/client/chat/RunningStatus.tsx) and [message-chrome.ts](https://github.com/deepseek-ai/deepseek-harness/tree/2e39e70496aa02986ca6a820c5d497e816b69d7e/packages/client/ui-chat/src/client/chat/message-chrome.ts).

### MIT License

Copyright (c) 2025 opencode

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### DeepSeek Harness MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### MIT License

Copyright © 2025 OpenHands contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the “Software”), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
