// The waveform's feed: the audio meter publishes bars about twenty times a second, and only the
// small component that draws them listens. Going through React state in the composer would
// re-render the whole box twenty times a second for a picture.

export type LevelListener = (bars: readonly number[]) => void;

export interface LevelFeed {
  readonly subscribe: (listener: LevelListener) => () => void;
  readonly publish: (bars: readonly number[]) => void;
}

export function createLevelFeed(): LevelFeed {
  const listeners = new Set<LevelListener>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    publish: (bars) => {
      for (const listener of listeners) {
        listener(bars);
      }
    },
  };
}
