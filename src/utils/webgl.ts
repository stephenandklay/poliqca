/**
 * WebGL 可用性与渲染健康检测：
 * - 无 webgl / webgl2 上下文（无 GPU / 驱动禁用）
 * - 软件渲染器（SwiftShader / llvmpipe / Microsoft Basic Render 等）
 * - 首帧缓冲未绘制有效像素（着色器编译失败或静默空画布）
 * 任一命中即触发 2D Equal Earth 兼容地图兜底。
 */

export type WebGLFallbackReason =
  | 'no-context'
  | 'software-renderer'
  | 'context-lost'
  | 'blank-first-frame';

export interface WebGLProbeResult {
  supported: boolean;
  reason?: WebGLFallbackReason;
  renderer?: string;
}

const SOFTWARE_RENDERER_PATTERN =
  /(swiftshader|swangle|llvmpipe|softpipe|software|basic render|microsoft basic|lavapipe|virgl|mesa offscreen|angle\s*\([^)]*software)/i;

function getProbeContext(
  canvas: HTMLCanvasElement,
): WebGLRenderingContext | WebGL2RenderingContext | null {
  const attrs: WebGLContextAttributes = {
    alpha: true,
    antialias: true,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  };
  const gl2 = canvas.getContext('webgl2', attrs);
  if (gl2) return gl2;
  const gl1 = canvas.getContext('webgl', attrs);
  if (gl1) return gl1;
  return canvas.getContext('experimental-webgl', attrs) as WebGLRenderingContext | null;
}

/** 探测浏览器是否具备可用的硬件 WebGL 渲染能力（在组件初始化时调用一次） */
export function probeWebGLSupport(): WebGLProbeResult {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { supported: false, reason: 'no-context' };
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 4;
    const gl = getProbeContext(canvas);
    if (!gl) return { supported: false, reason: 'no-context' };
    if (gl.isContextLost()) return { supported: false, reason: 'context-lost' };

    let renderer = '';
    try {
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      if (debugInfo) {
        renderer = String(
          gl.getParameter((debugInfo as { UNMASKED_RENDERER_WEBGL: number }).UNMASKED_RENDERER_WEBGL) ??
            '',
        );
      }
      if (!renderer) renderer = String(gl.getParameter(gl.RENDERER) ?? '');
    } catch {
      renderer = '';
    }

    if (SOFTWARE_RENDERER_PATTERN.test(renderer)) {
      return { supported: false, reason: 'software-renderer', renderer };
    }
    return { supported: true, renderer };
  } catch {
    return { supported: false, reason: 'no-context' };
  }
}

/**
 * 首帧健康检测：从默认帧缓冲采样数个点，确认确实绘制了非透明 / 非全黑像素。
 * 必须在 globe.update(...) 返回后的同一同步任务内调用（COBE 未开启 preserveDrawingBuffer）。
 */
export function hasValidRenderedPixels(canvas: HTMLCanvasElement): boolean {
  if (typeof document === 'undefined') return false;
  if (canvas.width <= 0 || canvas.height <= 0) return false;
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  try {
    gl = (canvas.getContext('webgl2') ||
      canvas.getContext('webgl')) as WebGLRenderingContext | WebGL2RenderingContext | null;
  } catch {
    gl = null;
  }
  if (!gl || gl.isContextLost()) return false;

  const buffer = new Uint8Array(4);
  const samples: Array<[number, number]> = [
    [0.5, 0.5],
    [0.42, 0.5],
    [0.58, 0.5],
    [0.5, 0.42],
    [0.5, 0.58],
    [0.35, 0.45],
    [0.65, 0.55],
  ];
  for (const [fx, fy] of samples) {
    const x = Math.min(canvas.width - 1, Math.max(0, Math.floor(canvas.width * fx)));
    const y = Math.min(canvas.height - 1, Math.max(0, Math.floor(canvas.height * fy)));
    try {
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buffer);
    } catch {
      return false;
    }
    const [r, g, b, a] = buffer;
    if (a > 8 || r + g + b > 24) return true;
  }
  return false;
}
