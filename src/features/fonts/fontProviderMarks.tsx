// The marks of Google Fonts, Fontsource and Fontshare, drawn as their own sites draw them (resources/fontProviderLogos/,
// NOTICE.md there for sources and terms): several shapes and colours each, so they do not fit the one-path brand set of
// src/ui/brandLogos/. Each drawing repeats its file's shapes byte for byte (fontProviderLogos.test.js holds it); never
// fetched, never injected as markup. Fontshare's "F" is `currentColor`, so it reads on any tile.
// i18n-ignore-file: shapes, not words.

export const FONT_PROVIDER_MARKS = ['googlefonts', 'fontsource', 'fontshare'] as const;
export type FontProviderMark = (typeof FONT_PROVIDER_MARKS)[number];

export function FontProviderMarkDrawing({ mark }: { readonly mark: FontProviderMark }) {
  switch (mark) {
    case 'googlefonts':
      return (
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false" data-font-mark={mark}>
          <path fill="#F29900" d="M13.5 2H8L1 13h5.5z" />
          <path fill="#1A73E8" d="M8 2h5v11H8z" />
          <circle fill="#EA4335" cx="3.25" cy="4.25" r="2.25" />
          <path fill="#0D652D" d="M13.33 10L13 13c-1.66 0-3-1.34-3-3s1.34-3 3-3l.33 3z" />
          <path fill="#174EA6" d="M10.5 4.5A2.5 2.5 0 0113 2l.45 2.5L13 7a2.5 2.5 0 01-2.5-2.5z" />
          <path fill="#1A73E8" d="M13 2a2.5 2.5 0 010 5" />
          <path fill="#34A853" d="M13 7c1.66 0 3 1.34 3 3s-1.34 3-3 3" />
        </svg>
      );
    case 'fontsource':
      return (
        <svg viewBox="0 0.5 30 30" aria-hidden="true" focusable="false" data-font-mark={mark}>
          <rect y="0.5" width="30" height="30" rx="4" fill="#625BF8" />
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M11.7 7.7H20.1L22.5 7.7V13.1H20.1V10.1L11.7 10.1V14.3L17.1 14.3V16.7H11.7V20.9H13.5V23.3H11.7H9.3L7.5 23.3V20.9H9.3V16.7H7.5V14.3H9.3V10.1H7.5V7.7L9.3 7.7H11.7Z"
            fill="#fff"
          />
        </svg>
      );
    case 'fontshare':
      return (
        <svg viewBox="-4.81 2.1 27.4 27.4" aria-hidden="true" focusable="false" data-font-mark={mark}>
          <path fill="currentColor" d="M5.03 6.56v7.76H16.3v4.38H5.03v10.8H-.08V2.1h17.94v4.46H5.03z" />
        </svg>
      );
    default: {
      const exhaustive: never = mark;
      return exhaustive;
    }
  }
}
