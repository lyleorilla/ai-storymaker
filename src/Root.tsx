import { Composition } from "remotion";
import { MyComposition } from "./Composition";
import { ThreeTest } from "./ThreeTest";
import { BridgeShort, BRIDGE_FRAMES } from "./videos/bridge/Bridge";
import { StoryShort, storyCompMetadata } from "./videos/story/Bridge";

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <MyComposition />
      <Composition
        id="ThreeTest"
        component={ThreeTest}
        durationInFrames={90}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="BridgeShort"
        component={BridgeShort}
        durationInFrames={BRIDGE_FRAMES}
        fps={30}
        width={1080}
        height={1920}
      />
      <Composition
        id="StoryShort"
        component={StoryShort}
        durationInFrames={BRIDGE_FRAMES}
        fps={30}
        width={1080}
        height={1920}
        calculateMetadata={storyCompMetadata}
      />
    </>
  );
};
