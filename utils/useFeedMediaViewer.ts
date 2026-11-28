import { useContext, useEffect, useRef, useState } from "react";

import { Post } from "../api/Posts";
import { MediaItemRow } from "../components/UI/MediaViewer.tsx/types";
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

export default function useFeedMediaViewer({
  url,
  posts,
  compact,
  loadMore,
  canLoadMore,
}: {
  url: string;
  posts: Post[];
  compact: boolean;
  loadMore: () => Promise<void>;
  canLoadMore: boolean;
}) {
  const { displayMedia, updateMedia, subscribeToVisibility } =
    useContext(MediaViewerContext);
  const session = useRef<{
    url: string;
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
          session.current = null;
          setFocusedIndex(null);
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

    let rowEnd = 0;
    const focusedRow = active.rows.findIndex(({ media }) => {
      rowEnd += media.length;
      return focusedIndex < rowEnd;
    });
    if (
      canLoadMore &&
      focusedRow >= 0 &&
      focusedRow >= active.rows.length - 3
    ) {
      void loadMore();
    }
  }, [posts, focusedIndex, url, canLoadMore, updateMedia]);

  return (post: Post, column: number) => {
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
      rows,
      seenPostIds: new Set(posts.map(({ id }) => id)),
      compact,
      getCurrentPost,
    };
    displayMedia({
      media: rows.map(({ media }) => media),
      initialIndex,
      getCurrentPost,
      onFocusedItemChange: setFocusedIndex,
      dismissOnSwipePastLastPost: false,
    });
    setFocusedIndex(initialIndex);
  };
}
