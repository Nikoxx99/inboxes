import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

export interface EmojiSuggestionState {
  active: boolean;
  query: string;
  from: number;
  to: number;
  items: { shortcode: string; emoji: string }[];
}

type FilterEmojiFn = (
  query: string,
  limit?: number
) => { shortcode: string; emoji: string }[];

let cachedFilterEmoji: FilterEmojiFn | null = null;
let loadingEmojiData: Promise<FilterEmojiFn> | null = null;

function loadFilterEmoji(): Promise<FilterEmojiFn> {
  if (cachedFilterEmoji) return Promise.resolve(cachedFilterEmoji);
  if (!loadingEmojiData) {
    loadingEmojiData = import("@/lib/emoji-data").then((m) => {
      cachedFilterEmoji = m.filterEmoji;
      return m.filterEmoji;
    });
  }
  return loadingEmojiData;
}

const emojiPluginKey = new PluginKey("emojiSuggestion");

export const EmojiSuggestion = Extension.create<{
  onStateChange: (state: EmojiSuggestionState) => void;
}>({
  name: "emojiSuggestion",

  addOptions() {
    return {
      onStateChange: () => {},
    };
  },

  addProseMirrorPlugins() {
    const { onStateChange } = this.options;

    return [
      new Plugin({
        key: emojiPluginKey,
        view() {
          let destroyed = false;
          let latestSeq = 0;

          return {
            update(view) {
              const { state } = view;
              const { selection } = state;

              if (!selection.empty) {
                latestSeq++;
                onStateChange({ active: false, query: "", from: 0, to: 0, items: [] });
                return;
              }

              const pos = selection.$from;
              const textBefore = pos.parent.textBetween(0, pos.parentOffset, undefined, "\ufffc");

              // Find the last `:` that's preceded by whitespace or is at line start
              const match = textBefore.match(/(^|[\s])(:([a-zA-Z0-9_+-]*))$/);
              if (!match) {
                latestSeq++;
                onStateChange({ active: false, query: "", from: 0, to: 0, items: [] });
                return;
              }

              const query = match[3]; // text after the `:`
              const colonOffset = textBefore.length - match[2].length;
              const from = pos.start() + colonOffset;
              const to = pos.start() + textBefore.length;

              if (cachedFilterEmoji) {
                const items = cachedFilterEmoji(query, 8);
                onStateChange({ active: true, query, from, to, items });
                return;
              }

              const seq = ++latestSeq;
              void loadFilterEmoji().then((filterEmoji) => {
                if (destroyed || seq !== latestSeq) return;
                onStateChange({
                  active: true,
                  query,
                  from,
                  to,
                  items: filterEmoji(query, 8),
                });
              });
            },
            destroy() {
              destroyed = true;
              latestSeq++;
              onStateChange({ active: false, query: "", from: 0, to: 0, items: [] });
            },
          };
        },
      }),
    ];
  },
});
