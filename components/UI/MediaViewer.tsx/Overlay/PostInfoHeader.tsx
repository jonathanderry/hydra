import FontAwesome6 from "@react-native-vector-icons/fontawesome6";
import { StackActions, useNavigation } from "@react-navigation/native";
import { useContext } from "react";
import { Animated, StyleSheet, Text, View } from "react-native";
import { Touchable } from "react-native-gesture-handler";

import { Post } from "../../../../api/Posts";
import { PostDetail } from "../../../../api/PostDetail";
import { PostSettingsContext } from "../../../../contexts/SettingsContexts/PostSettingsContext";
import { PageTypeToNavName } from "../../../../utils/PageTypeToNavName";
import RedditURL from "../../../../utils/RedditURL";
import { OVERLAY_BACKGROUND_COLOR, OverlayIsland } from "./OverlayContext";

export default function PostInfoHeader({
  post,
  closeViewer,
  titleOpacity,
  controlsOpacity,
  controlsVisible,
}: {
  post: Post | PostDetail;
  closeViewer: () => void;
  titleOpacity: Animated.Value;
  controlsOpacity: Animated.Value;
  controlsVisible: boolean;
}) {
  const { dispatch } = useNavigation();
  const { showMediaPostInfo } = useContext(PostSettingsContext);

  const openLink = (link: string) => {
    const pageType = RedditURL.getPageType(link);
    /**
     * We have to use dispatch because this can be called from outside the tabs navigator.
     */
    dispatch(
      StackActions.push(PageTypeToNavName[pageType], {
        url: link,
      }),
    );
    closeViewer();
  };

  return (
    <View style={styles.topRow} pointerEvents="box-none">
      <Animated.View
        style={[styles.chipSlot, { opacity: titleOpacity }]}
        pointerEvents={controlsVisible ? "box-none" : "none"}
      >
        {showMediaPostInfo ? (
          <OverlayIsland style={styles.chipIsland}>
            <View style={styles.postChip}>
              <Text style={styles.metadataText}>
                {post.author && post.author !== "[deleted]" ? (
                  <Text
                    accessibilityRole="link"
                    onPress={() => openLink(`/user/${post.author}`)}
                  >
                    u/{post.author}
                  </Text>
                ) : (
                  <Text>[deleted]</Text>
                )}
                {" on "}
                <Text
                  accessibilityRole="link"
                  onPress={() => openLink(`/r/${post.subreddit}`)}
                >
                  r/{post.subreddit}
                </Text>
              </Text>
              <Touchable onPress={() => openLink(post.link)}>
                <Text style={styles.title}>{post.title}</Text>
              </Touchable>
            </View>
          </OverlayIsland>
        ) : null}
      </Animated.View>
      <Animated.View
        style={{ opacity: controlsOpacity }}
        pointerEvents={controlsVisible ? "auto" : "none"}
        accessibilityElementsHidden={!controlsVisible}
        importantForAccessibility={
          controlsVisible ? "auto" : "no-hide-descendants"
        }
      >
        <OverlayIsland>
          <Touchable
            activeOpacity={0.2}
            animationDuration={{ in: 0, out: 150 }}
            onPress={closeViewer}
            accessibilityLabel="Close media viewer"
            style={styles.closeButton}
          >
            <FontAwesome6
              iconStyle="solid"
              name="xmark"
              size={20}
              color="white"
            />
          </Touchable>
        </OverlayIsland>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingHorizontal: 10,
    paddingTop: 10,
  },
  chipSlot: {
    flex: 1,
  },
  chipIsland: {
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  postChip: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: OVERLAY_BACKGROUND_COLOR,
    gap: 3,
  },
  closeButton: {
    backgroundColor: OVERLAY_BACKGROUND_COLOR,
    padding: 10,
    borderRadius: 100,
    width: 40,
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    color: "white",
    fontSize: 15,
    fontWeight: 500,
  },
  metadataText: {
    color: "white",
    fontSize: 12,
    opacity: 0.85,
  },
});
