import { useContext, useEffect, useMemo, useRef, useState } from "react";

import { FlashListRef } from "@shopify/flash-list";
import { RedditDataObject } from "../api/RedditData";
import { Post } from "../api/Posts";
import { MediaItemRow } from "../components/UI/MediaViewer.tsx/types";
import { PostSettingsContext } from "../contexts/SettingsContexts/PostSettingsContext";
import { MediaViewerContext } from "../contexts/MediaViewerContext";

type FeedMediaPost = {
  post: Post;
  media: MediaItemRow;
};

function getFeedMedia(post: Post, compact: boolean): MediaItemRow {
  const source = !compact && post.crossPost ? post.crossPost : post;
  if (source.crossCommentLink) return [];
  if (source.videos.length) {
    return source.videos.map((video) => ({ type: "video", source: video }));
  }
  if (source.externalLink && (compact || source.openGraphData)) return [];
  return source.images.map((image) => ({ type: "image", source: image }));
}

function findMediaRow(rows: FeedMediaPost[], index: number) {
  let rowEnd = 0;
  return rows.findIndex(({ media }) => {
    rowEnd += media.length;
    return index < rowEnd;
  });
}

export default function useFeedMediaViewer<T extends RedditDataObject>({
  url,
  items,
  loadMore,
  canLoadMore,
}: {
  url: string;
  items: T[];
  loadMore: () => Promise<void>;
  canLoadMore: boolean;
}) {
  const listRef = useRef<FlashListRef<T>>(null);
  const currentFeed = useRef({ url, items });
  currentFeed.current = { url, items };
  const posts = useMemo(
    () => items.filter((item): item is T & Post => item.type === "post"),
    [items],
  );
  const { postCompactMode: compact } = useContext(PostSettingsContext);
  const { displayMedia, updateMedia, subscribeToVisibility } =
    useContext(MediaViewerContext);
  const session = useRef<{
    url: string;
    openedPostId: string;
    focusedMediaIndex: number;
    rows: FeedMediaPost[];
    seenPostIds: Set<string>;
    compact: boolean;
    getCurrentPost: (index: number) => Post | null;
  } | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);

  useEffect(
    () =>
      subscribeToVisibility((showing) => {
        if (!showing) {
          const active = session.current;
          session.current = null;
          setFocusedIndex(null);
          const feed = currentFeed.current;
          if (!active || active.url !== feed.url) return;
          const lastPost =
            active.rows[findMediaRow(active.rows, active.focusedMediaIndex)]
              ?.post;
          if (!lastPost || lastPost.id === active.openedPostId) return;

          const index = feed.items.findIndex(
            (item) => item.type === "post" && item.id === lastPost.id,
          );
          if (index >= 0) {
            void listRef.current
              ?.scrollToIndex({
                index,
                animated: false,
                viewPosition: 0.2,
              })
              .catch(() => {});
          }
        }
      }),
    [subscribeToVisibility],
  );

  useEffect(() => {
    const active = session.current;
    if (!active || active.url !== url || focusedIndex === null) return;

    // Only append so the focused post and album position never shift.
    const previousLength = active.rows.length;
    for (const post of posts) {
      if (active.seenPostIds.has(post.id)) continue;
      active.seenPostIds.add(post.id);
      const media = getFeedMedia(post, active.compact);
      if (media.length) active.rows.push({ post, media });
    }
    if (active.rows.length !== previousLength) {
      updateMedia(
        active.rows.map(({ media }) => media),
        active.getCurrentPost,
      );
    }

    const focusedRow = findMediaRow(active.rows, focusedIndex);
    if (
      canLoadMore &&
      focusedRow >= 0 &&
      focusedRow >= active.rows.length - 3
    ) {
      void loadMore();
    }
  }, [posts, focusedIndex, url, canLoadMore, updateMedia]);

  const openFeedMedia = (post: Post, column: number) => {
    const rows = posts.flatMap((item) => {
      const media = getFeedMedia(item, compact);
      return media.length ? [{ post: item, media }] : [];
    });
    const row = rows.findIndex(({ post: item }) => item.id === post.id);
    if (row < 0) return;
    const initialIndex =
      rows
        .slice(0, row)
        .reduce((offset, { media }) => offset + media.length, 0) + column;
    const getCurrentPost = (index: number) => rows[index]?.post ?? null;
    session.current = {
      url,
      openedPostId: post.id,
      focusedMediaIndex: initialIndex,
      rows,
      seenPostIds: new Set(posts.map(({ id }) => id)),
      compact,
      getCurrentPost,
    };
    displayMedia({
      media: rows.map(({ media }) => media),
      initialIndex,
      getCurrentPost,
      onFocusedItemChange: (index) => {
        if (session.current?.getCurrentPost !== getCurrentPost) return;
        session.current.focusedMediaIndex = index;
        setFocusedIndex(index);
      },
      dismissOnSwipePastLastPost: false,
    });
    setFocusedIndex(initialIndex);
  };

  return { openFeedMedia, listRef };
}
