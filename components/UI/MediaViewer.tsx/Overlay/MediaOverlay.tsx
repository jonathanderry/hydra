import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Animated, AppState, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Post } from "../../../../api/Posts";
import { PostDetail } from "../../../../api/PostDetail";
import { useSharedVideoPlayer } from "../../../../utils/useSharedVideoPlayer";
import { MediaItem } from "../types";
import AlbumNavigation from "./AlbumNavigation";
import { SaveMediaButton, ShareMediaButton } from "./MediaActionButtons";
import {
  OVERLAY_BACKGROUND_COLOR,
  OverlayInteractionContext,
  OverlayIsland,
} from "./OverlayContext";
import PostInfoHeader from "./PostInfoHeader";
import {
  PlaybackCluster,
  PlaybackRateButton,
  MuteButton,
} from "./VideoPlaybackControls";
import VideoSeekBar from "./VideoSeekBar";

const AUTO_HIDE_MS = 3500;
const HIDDEN_CONTROLS_TITLE_MS = 4000;

export type MediaOverlayHandle = {
  toggle: () => void;
  fadeTitleOnSwipe: () => void;
};

type MediaOverlayProps = {
  post: Post | PostDetail | null;
  focusedItem: MediaItem | undefined;
  albumIndex: number;
  albumSize: number;
  onAlbumStep: (direction: "left" | "right") => void;
  closeViewer: () => void;
};

/**
 * The full chrome layer of the media viewer. Owns its own visibility: it
 * starts shown, fades out after a few seconds of video playback, and the
 * viewer toggles it through the imperative handle when the content is tapped.
 */
const MediaOverlay = forwardRef<MediaOverlayHandle, MediaOverlayProps>(
  function MediaOverlay(
    { post, focusedItem, albumIndex, albumSize, onAlbumStep, closeViewer },
    ref,
  ) {
    const insets = useSafeAreaInsets();

    const [isBackgrounded, setIsBackgrounded] = useState(
      AppState.currentState === "background",
    );
    const [visible, setVisible] = useState(true);
    const visibleRef = useRef(true);
    const opacity = useRef(new Animated.Value(1));
    const titleOpacity = useRef(new Animated.Value(1));
    const titleTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
    const isPlayingRef = useRef(false);
    const hideTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

    const videoItem =
      focusedItem?.type === "video" && !focusedItem.source.sourceLoadError
        ? focusedItem
        : null;

    /**
     * We need to drop the player when the app is backgrounded or the player
     * can't be discarded to reduce memory. This is essentially the
     * MediaOverlay version of DismountWhenBackgrounded wrapping the video
     * components.
     */
    const player = useSharedVideoPlayer(
      videoItem && !isBackgrounded ? (videoItem.source.source ?? null) : null,
      true,
    );

    const showVideoControls = !!videoItem && !!player;

    const hasAudio = videoItem?.source.hasAudio ?? false;

    const cancelAutoHide = () => {
      if (hideTimeout.current) {
        clearTimeout(hideTimeout.current);
        hideTimeout.current = null;
      }
    };

    const bumpAutoHide = () => {
      cancelAutoHide();
      hideTimeout.current = setTimeout(() => {
        hideTimeout.current = null;
        if (isPlayingRef.current) {
          setVisibility(false);
        }
      }, AUTO_HIDE_MS);
    };

    const setVisibility = (shown: boolean) => {
      visibleRef.current = shown;
      setVisible(shown);
      Animated.timing(opacity.current, {
        toValue: shown ? 1 : 0,
        duration: 150,
        useNativeDriver: true,
      }).start();
      if (shown) {
        bumpAutoHide();
      } else {
        cancelAutoHide();
      }
    };

    const fadeTitle = () => {
      if (titleTimeout.current !== null) {
        clearTimeout(titleTimeout.current);
        titleTimeout.current = null;
      }
      Animated.timing(titleOpacity.current, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start();
    };

    useEffect(() => {
      const title = titleOpacity.current;
      title.stopAnimation();
      title.setValue(1);
      if (!visible) {
        titleTimeout.current = setTimeout(fadeTitle, HIDDEN_CONTROLS_TITLE_MS);
      }
      return () => {
        if (titleTimeout.current !== null) {
          clearTimeout(titleTimeout.current);
          titleTimeout.current = null;
        }
        title.stopAnimation();
      };
    }, [post?.id, visible]);

    useImperativeHandle(ref, () => ({
      fadeTitleOnSwipe: () => {
        if (!visibleRef.current) fadeTitle();
      },
      toggle: () => setVisibility(!visibleRef.current),
    }));

    useEffect(() => {
      const subscription = AppState.addEventListener("change", (state) =>
        setIsBackgrounded(state === "background"),
      );
      return () => subscription.remove();
    }, []);

    /**
     * Playback drives the countdown: controls stay up while the video is
     * paused, and scrubbing pauses the video so it suspends the countdown
     * for free.
     */
    useEffect(() => {
      if (!player) {
        isPlayingRef.current = false;
        cancelAutoHide();
        return;
      }
      const applyPlaying = (playing: boolean) => {
        isPlayingRef.current = playing;
        if (playing) {
          bumpAutoHide();
        } else {
          cancelAutoHide();
        }
      };
      applyPlaying(player.playing);
      const subscription = player.addListener("playingChange", (e) =>
        applyPlaying(e.isPlaying),
      );
      return () => subscription.remove();
    }, [player]);

    useEffect(() => () => cancelAutoHide(), []);

    return (
      <View
        style={[
          styles.overlay,
          {
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          },
        ]}
        pointerEvents="box-none"
      >
        <OverlayInteractionContext.Provider value={{ bumpAutoHide }}>
          {post ? (
            <PostInfoHeader
              post={post}
              closeViewer={closeViewer}
              titleOpacity={titleOpacity.current}
              controlsOpacity={opacity.current}
              controlsVisible={visible}
            />
          ) : null}
          <Animated.View
            style={[styles.controls, { opacity: opacity.current }]}
            pointerEvents={visible ? "box-none" : "none"}
            accessibilityElementsHidden={!visible}
            importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
          >
            <View style={styles.middle} pointerEvents="box-none">
              {showVideoControls ? (
                <PlaybackCluster
                  key={`cluster-${videoItem.source.source}`}
                  player={player}
                />
              ) : null}
            </View>
            <View style={styles.bottom} pointerEvents="box-none">
              {showVideoControls ? (
                <>
                  {albumSize > 1 ? (
                    <AlbumNavigation
                      albumIndex={albumIndex}
                      albumSize={albumSize}
                      onStep={onAlbumStep}
                    />
                  ) : null}
                  <View
                    key={videoItem.source.source}
                    style={styles.videoActionsContainer}
                  >
                    <OverlayIsland style={styles.videoActionsRow}>
                      <MuteButton player={player} hasAudio={hasAudio} />
                      <PlaybackRateButton player={player} />
                    </OverlayIsland>
                    <OverlayIsland style={styles.videoActionsRow}>
                      <SaveMediaButton item={videoItem} />
                      <ShareMediaButton item={videoItem} />
                    </OverlayIsland>
                  </View>
                  <OverlayIsland
                    key={videoItem.source.source}
                    style={styles.controlsCard}
                  >
                    <VideoSeekBar player={player} />
                  </OverlayIsland>
                </>
              ) : focusedItem?.type === "image" ? (
                <>
                  <OverlayIsland style={styles.imageActionsRow}>
                    <SaveMediaButton item={focusedItem} />
                    <ShareMediaButton item={focusedItem} />
                  </OverlayIsland>
                  {albumSize > 1 ? (
                    <AlbumNavigation
                      albumIndex={albumIndex}
                      albumSize={albumSize}
                      onStep={onAlbumStep}
                    />
                  ) : null}
                </>
              ) : null}
            </View>
          </Animated.View>
          {albumSize > 1 && (
            <View style={styles.albumIndicator} pointerEvents="none">
              <View
                style={styles.albumBadge}
                accessible
                accessibilityLabel={`Album item ${albumIndex + 1} of ${albumSize}`}
              >
                {albumSize <= 12 ? (
                  Array.from({ length: albumSize }, (_, index) => (
                    <View
                      key={index}
                      style={[
                        styles.albumDot,
                        index === albumIndex && styles.activeAlbumDot,
                      ]}
                    />
                  ))
                ) : (
                  <Text style={styles.albumCount}>
                    {albumIndex + 1} / {albumSize}
                  </Text>
                )}
              </View>
            </View>
          )}
        </OverlayInteractionContext.Provider>
      </View>
    );
  },
);

export default MediaOverlay;

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    width: "100%",
    height: "100%",
    zIndex: 1,
  },
  controls: { flex: 1 },
  albumIndicator: {
    alignItems: "center",
    paddingTop: 8,
    paddingBottom: 6,
  },
  albumBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 14,
    backgroundColor: "rgba(0, 0, 0, 0.38)",
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  albumDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255, 255, 255, 0.48)",
  },
  activeAlbumDot: {
    backgroundColor: "white",
  },
  albumCount: {
    color: "white",
    fontSize: 11,
    fontVariant: ["tabular-nums"],
  },
  middle: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  bottom: {
    gap: 10,
  },
  controlsCard: {
    marginHorizontal: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: OVERLAY_BACKGROUND_COLOR,
  },
  videoActionsContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginHorizontal: 10,
  },
  videoActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  imageActionsRow: {
    flexDirection: "row",
    alignSelf: "flex-end",
    marginRight: 10,
    gap: 10,
  },
});
