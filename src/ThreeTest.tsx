import { AbsoluteFill, continueRender, delayRender, useCurrentFrame } from "remotion";
import { ThreeCanvas } from "@remotion/three";
import * as THREE from "three";
import { useEffect, useMemo, useState } from "react";

const queryRenderer = (): Promise<string> => {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement("canvas");
      const gl = (canvas.getContext("webgl2") ??
        canvas.getContext("webgl")) as WebGLRenderingContext | null;
      if (!gl) {
        resolve("NO WEBGL CONTEXT");
        return;
      }
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      const masked = String(gl.getParameter(gl.RENDERER));
      const unmasked = ext
        ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
        : null;
      const vendor = ext
        ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL))
        : null;
      const lossCtx = new WebGLContextEvent("webglcontextlost");
      void lossCtx;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      resolve(
        [
          `RENDERER=${masked}`,
          `UNMASKED=${unmasked ?? "(extension blocked)"}`,
          `VENDOR=${vendor ?? "-"}`,
        ].join(" | "),
      );
    } catch (e) {
      resolve(`PROBE ERROR: ${String(e)}`);
    }
  });
};

const makeTexture = (): THREE.CanvasTexture => {
  const size = 256;
  const cell = size / 8;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const colors = ["#e74c3c", "#3498db", "#f1c40f", "#2ecc71"];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      ctx.fillStyle = colors[(x + y * 3) % colors.length];
      ctx.fillRect(x * cell, y * cell, cell, cell);
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x * cell, y * cell, cell, cell);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
};

export const ThreeTest: React.FC = () => {
  const frame = useCurrentFrame();
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    const handle = delayRender("gl-probe");
    queryRenderer().then((s) => {
      console.log(`[GLINFO] ${s}`);
      setInfo(s);
      continueRender(handle);
    });
  }, []);

  const texture = useMemo(() => makeTexture(), []);

  return (
    <AbsoluteFill style={{ backgroundColor: "#141420" }}>
      <ThreeCanvas
        width={1080}
        height={1920}
        camera={{ fov: 50, position: [0, 0, 5] }}
      >
        <color attach="background" args={["#141420"]} />
        <ambientLight intensity={0.5} />
        <directionalLight position={[4, 6, 8]} intensity={2.2} />
        <mesh rotation={[frame * 0.05, frame * 0.1, 0]}>
          <boxGeometry args={[2.4, 2.4, 2.4]} />
          <meshStandardMaterial map={texture} />
        </mesh>
      </ThreeCanvas>
      <div
        style={{
          position: "absolute",
          top: 40,
          left: 30,
          right: 30,
          fontFamily: "monospace",
          fontSize: 30,
          color: "#8f8",
          wordBreak: "break-all",
          background: "rgba(0,0,0,0.6)",
          padding: 12,
        }}
      >
        {info ?? "probing..."}
      </div>
    </AbsoluteFill>
  );
};
