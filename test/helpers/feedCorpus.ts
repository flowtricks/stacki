// The feed corpus: real-shaped feeds (plain RSS 2.0, WordPress, Medium, a podcast, RSS 1.0 RDF, RSS 0.91 with its
// public DOCTYPE, Atom with html and xhtml content, YouTube's Atom) and hostile or broken documents (entity bombs,
// external entities, deep nesting, huge attributes, bad encodings, NUL, malformed XML). Each case states the result
// the reader must give, so the parser suite and the loader parity suite read the same truth. A seeded generator adds
// random XML-ish text for the fuzz suites. Built in code so every byte is exactly what the case says. Pure: no I/O.

export type FeedExpectation =
  | {
      readonly kind: 'feed';
      readonly format: 'rss' | 'rdf' | 'atom';
      readonly title: string;
      readonly count: number;
      /** Fields of the first item that must match exactly. */
      readonly first: Readonly<Record<string, unknown>>;
    }
  | { readonly kind: 'problem'; readonly code: string; readonly line?: number };

export interface FeedCase {
  readonly name: string;
  readonly bytes: Uint8Array;
  readonly expect: FeedExpectation;
}

const encoder = new TextEncoder();
const utf8 = (text: string): Uint8Array => encoder.encode(text);

const RSS2 = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Example News</title>
    <link>https://news.example.com/</link>
    <description>Daily &amp; weekly news</description>
    <atom:link href="https://news.example.com/feed.xml" rel="self" type="application/rss+xml"/>
    <item>
      <title>Hello &amp; welcome</title>
      <link>https://news.example.com/2026/hello-world.html</link>
      <guid>https://news.example.com/?p=1</guid>
      <pubDate>Tue, 01 Dec 2026 09:30:00 GMT</pubDate>
      <description>&lt;p&gt;First &lt;b&gt;post&lt;/b&gt;.&lt;/p&gt;&lt;p&gt;Second paragraph.&lt;/p&gt;</description>
      <category>News</category>
      <category>News</category>
      <category>Welcome</category>
    </item>
    <item>
      <title>Second</title>
      <link>https://news.example.com/2026/second</link>
      <pubDate>Wed, 02 Dec 2026 10:00:00 +0100</pubDate>
      <description>Plain text</description>
    </item>
  </channel>
</rss>
`;

const WORDPRESS = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"
	xmlns:content="http://purl.org/rss/1.0/modules/content/"
	xmlns:wfw="http://wellformedweb.org/CommentAPI/"
	xmlns:dc="http://purl.org/dc/elements/1.1/"
	xmlns:atom="http://www.w3.org/2005/Atom"
	xmlns:sy="http://purl.org/rss/1.0/modules/syndication/"
	xmlns:slash="http://purl.org/rss/1.0/modules/slash/"
	>
<channel>
	<title>A WordPress Site</title>
	<atom:link href="https://wp.example.org/feed/" rel="self" type="application/rss+xml" />
	<link>https://wp.example.org</link>
	<description>Just another WordPress site</description>
	<lastBuildDate>Mon, 30 Nov 2026 18:04:11 +0000</lastBuildDate>
	<language>en-US</language>
	<sy:updatePeriod>hourly</sy:updatePeriod>
	<generator>https://wordpress.org/?v=6.7</generator>
	<item>
		<title>Caf&#233; opening &#8211; this week</title>
		<link>https://wp.example.org/cafe-opening/</link>
		<comments>https://wp.example.org/cafe-opening/#respond</comments>
		<dc:creator><![CDATA[Anna Lee]]></dc:creator>
		<pubDate>Mon, 30 Nov 2026 18:04:11 +0000</pubDate>
		<category><![CDATA[Events]]></category>
		<category><![CDATA[Food]]></category>
		<guid isPermaLink="false">https://wp.example.org/?p=123</guid>
		<description><![CDATA[We open on Friday&#8230; [&#8230;]]]></description>
		<content:encoded><![CDATA[<p>We open on <strong>Friday</strong>.</p>
<figure class="wp-block-image"><img src="https://wp.example.org/wp-content/uploads/cafe.jpg" alt="" /></figure>
<script>alert('x')</script>
<p>Come by!<br>Bring friends.</p>]]></content:encoded>
		<wfw:commentRss>https://wp.example.org/cafe-opening/feed/</wfw:commentRss>
		<slash:comments>0</slash:comments>
	</item>
</channel>
</rss>
`;

const MEDIUM = `<?xml version="1.0" encoding="UTF-8"?><rss xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom" version="2.0" xmlns:cc="http://cyber.law.harvard.edu/rss/creativeCommonsRssModule.html"><channel><title><![CDATA[Stories by Sam on Medium]]></title><description><![CDATA[Stories by Sam on Medium]]></description><link>https://medium.com/@sam?source=rss-1</link><image><url>https://cdn-images-1.medium.com/fit/c/150/150/1*a.png</url><title>Stories by Sam on Medium</title><link>https://medium.com/@sam?source=rss-1</link></image><generator>Medium</generator><lastBuildDate>Sun, 29 Nov 2026 12:00:00 GMT</lastBuildDate><atom:link href="https://medium.com/@sam/feed" rel="self" type="application/rss+xml"/><item><title><![CDATA[Design systems that last]]></title><link>https://medium.com/@sam/design-systems-that-last-4f2a9c1b2d3e?source=rss-1</link><guid isPermaLink="false">https://medium.com/p/4f2a9c1b2d3e</guid><category><![CDATA[design]]></category><category><![CDATA[ux]]></category><dc:creator><![CDATA[Sam]]></dc:creator><pubDate>Sun, 29 Nov 2026 11:58:01 GMT</pubDate><atom:updated>2026-11-29T11:58:01.123Z</atom:updated><content:encoded><![CDATA[<h3>Design systems that last</h3><figure><img alt="" src="https://cdn-images-1.medium.com/max/1024/1*b.jpeg" /></figure><p>Tokens first.</p><img src="https://medium.com/_/stat?event=post.clientViewed" width="1" height="1" alt="">]]></content:encoded></item></channel></rss>`;

const PODCAST = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>The Example Show</title>
  <link>https://podcast.example.com</link>
  <itunes:author>Jo Host</itunes:author>
  <itunes:image href="https://podcast.example.com/cover.jpg"/>
  <item>
    <title>Episode 12: Bounds</title>
    <itunes:title>Bounds</itunes:title>
    <enclosure url="https://cdn.example.com/ep12.mp3" length="48213642" type="audio/mpeg"/>
    <guid isPermaLink="false">ep-12-uuid-0001</guid>
    <pubDate>Fri, 27 Nov 2026 06:00:00 -0500</pubDate>
    <itunes:duration>00:42:13</itunes:duration>
    <itunes:image href="https://podcast.example.com/ep12.jpg"/>
    <description>Show notes &lt;a href="javascript:alert(1)"&gt;here&lt;/a&gt;.</description>
  </item>
  <item>
    <title>Episode 11</title>
    <enclosure url="data:audio/mpeg;base64,AAAA" type="audio/mpeg"/>
    <guid isPermaLink="false">ep-11-uuid-0002</guid>
    <pubDate>not a real date</pubDate>
  </item>
</channel>
</rss>
`;

const RDF = `<?xml version="1.0" encoding="utf-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel rdf:about="https://rdf.example.net/">
    <title>RDF Site</title>
    <link>https://rdf.example.net/</link>
    <description>An RSS 1.0 feed</description>
    <items><rdf:Seq><rdf:li rdf:resource="https://rdf.example.net/a"/></rdf:Seq></items>
  </channel>
  <item rdf:about="https://rdf.example.net/a">
    <title>Item A</title>
    <link>https://rdf.example.net/a</link>
    <description>About A</description>
    <dc:date>2026-11-30T08:00:00+02:00</dc:date>
    <dc:creator>Rdf Writer</dc:creator>
    <dc:subject>Science</dc:subject>
  </item>
  <item rdf:about="https://rdf.example.net/b">
    <title>Item B</title>
    <link>https://rdf.example.net/b</link>
  </item>
</rdf:RDF>
`;

const RSS091 = `<?xml version="1.0" encoding="ISO-8859-1"?>
<!DOCTYPE rss PUBLIC "-//Netscape Communications//DTD RSS 0.91//EN" "http://my.netscape.com/publish/formats/rss-0.91.dtd">
<rss version="0.91">
<channel>
<title>Old School</title>
<link>https://old.example.com/</link>
<description>Since 1999</description>
<language>en-us</language>
<item>
<title>Still&nbsp;here</title>
<link>https://old.example.com/still-here.html</link>
<description>An &quot;old&quot; item &unknown; stays.</description>
</item>
</channel>
</rss>
`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en">
  <title type="html">Atom &amp;lt;Example&amp;gt;</title>
  <subtitle>Notes</subtitle>
  <link href="https://atom.example.org/"/>
  <link rel="self" href="https://atom.example.org/atom.xml"/>
  <updated>2026-11-28T12:00:00Z</updated>
  <author><name>Feed Author</name></author>
  <id>urn:uuid:60a76c80-d399-11d9-b93C-0003939e0af6</id>
  <entry>
    <title>Relative &lt;links&gt;</title>
    <link rel="alternate" type="text/html" href="/2026/11/relative-links"/>
    <link rel="enclosure" type="image/png" href="https://atom.example.org/cover.png"/>
    <id>tag:atom.example.org,2026:entry-1</id>
    <published>2026-11-28T09:00:00-05:00</published>
    <updated>2026-11-28T10:00:00Z</updated>
    <summary type="html">&lt;p&gt;Short&lt;/p&gt;</summary>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Para one.</p><p>Para <em>two</em> <img src="/img/two.png"/></p></div></content>
    <category term="notes" label="Notes"/>
    <category term="atom"/>
  </entry>
  <entry>
    <title type="text">Text entry</title>
    <link href="https://atom.example.org/text-entry"/>
    <id>tag:atom.example.org,2026:entry-2</id>
    <updated>2026-11-27</updated>
    <content type="text">Line one
Line two &lt;b&gt;not bold&lt;/b&gt;</content>
    <author><name>Entry Author</name></author>
  </entry>
</feed>
`;

const YOUTUBE = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <link rel="self" href="http://www.youtube.com/feeds/videos.xml?channel_id=UC123"/>
 <id>yt:channel:UC123</id>
 <yt:channelId>UC123</yt:channelId>
 <title>Example Channel</title>
 <link rel="alternate" href="https://www.youtube.com/channel/UC123"/>
 <author><name>Example Channel</name><uri>https://www.youtube.com/channel/UC123</uri></author>
 <published>2020-01-01T00:00:00+00:00</published>
 <entry>
  <id>yt:video:abcDEF12345</id>
  <yt:videoId>abcDEF12345</yt:videoId>
  <yt:channelId>UC123</yt:channelId>
  <title>How we build feeds</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=abcDEF12345"/>
  <author><name>Example Channel</name><uri>https://www.youtube.com/channel/UC123</uri></author>
  <published>2026-11-20T15:00:06+00:00</published>
  <updated>2026-11-21T01:02:03+00:00</updated>
  <media:group>
   <media:title>How we build feeds</media:title>
   <media:content url="https://www.youtube.com/v/abcDEF12345?version=3" type="application/x-shockwave-flash" width="640" height="390"/>
   <media:thumbnail url="https://i1.ytimg.com/vi/abcDEF12345/hqdefault.jpg" width="480" height="360"/>
   <media:description>Line one of the description.
Line two.</media:description>
   <media:community><media:starRating count="10" average="5.00" min="1" max="5"/></media:community>
  </media:group>
 </entry>
</feed>
`;

const BILLION_LAUGHS = `<?xml version="1.0"?>
<!DOCTYPE lolz [
 <!ENTITY lol "lol">
 <!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;">
 <!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">
]>
<rss version="2.0"><channel><title>&lol3;</title></channel></rss>`;

const XXE = `<?xml version="1.0"?>
<!DOCTYPE rss [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<rss version="2.0"><channel><title>&xxe;</title></channel></rss>`;

const EXTERNAL_PARAMETER = `<?xml version="1.0"?>
<!DOCTYPE rss [<!ELEMENT rss ANY>]>
<rss version="2.0"><channel><title>x</title></channel></rss>`;

const items = (count: number) =>
  `<rss version="2.0"><channel><title>Many</title>${Array.from({ length: count }, (_, index) => `<item><title>Item ${index}</title></item>`).join('')}</channel></rss>`;

export const FEED_CORPUS: readonly FeedCase[] = [
  {
    name: 'rss2-basic',
    bytes: utf8(RSS2),
    expect: {
      kind: 'feed',
      format: 'rss',
      title: 'Example News',
      count: 2,
      first: {
        id: 'hello-world',
        guid: 'https://news.example.com/?p=1',
        title: 'Hello & welcome',
        link: 'https://news.example.com/2026/hello-world.html',
        published: '2026-12-01T09:30:00.000Z',
        summary: 'First post.\n\nSecond paragraph.',
        content: undefined,
        categories: ['News', 'Welcome'],
        image: undefined,
      },
    },
  },
  {
    name: 'wordpress',
    bytes: utf8(WORDPRESS),
    expect: {
      kind: 'feed',
      format: 'rss',
      title: 'A WordPress Site',
      count: 1,
      first: {
        id: 'cafe-opening',
        guid: 'https://wp.example.org/?p=123',
        title: 'Café opening – this week',
        author: 'Anna Lee',
        published: '2026-11-30T18:04:11.000Z',
        summary: 'We open on Friday… […]',
        content: 'We open on Friday.\n\nCome by!\nBring friends.',
        categories: ['Events', 'Food'],
        image: 'https://wp.example.org/wp-content/uploads/cafe.jpg',
      },
    },
  },
  {
    name: 'medium',
    bytes: utf8(MEDIUM),
    expect: {
      kind: 'feed',
      format: 'rss',
      title: 'Stories by Sam on Medium',
      count: 1,
      first: {
        id: 'design-systems-that-last-4f2a9c1b2d3e',
        author: 'Sam',
        updated: '2026-11-29T11:58:01.123Z',
        content: 'Design systems that last\n\nTokens first.',
        image: 'https://cdn-images-1.medium.com/max/1024/1*b.jpeg',
        categories: ['design', 'ux'],
      },
    },
  },
  {
    name: 'podcast',
    bytes: utf8(PODCAST),
    expect: {
      kind: 'feed',
      format: 'rss',
      title: 'The Example Show',
      count: 2,
      first: {
        id: 'ep-12-uuid-0001',
        guid: 'ep-12-uuid-0001',
        link: undefined,
        // The show's author stands in for an episode without its own.
        author: 'Jo Host',
        published: '2026-11-27T11:00:00.000Z',
        summary: 'Show notes here.',
        enclosure: 'https://cdn.example.com/ep12.mp3',
        enclosureType: 'audio/mpeg',
        image: 'https://podcast.example.com/ep12.jpg',
      },
    },
  },
  {
    name: 'rdf',
    bytes: utf8(RDF),
    expect: {
      kind: 'feed',
      format: 'rdf',
      title: 'RDF Site',
      count: 2,
      first: {
        id: 'a',
        guid: 'https://rdf.example.net/a',
        published: '2026-11-30T06:00:00.000Z',
        author: 'Rdf Writer',
        categories: ['Science'],
        summary: 'About A',
      },
    },
  },
  {
    name: 'rss091-public-doctype',
    bytes: utf8(RSS091),
    expect: {
      kind: 'feed',
      format: 'rss',
      title: 'Old School',
      count: 1,
      first: { id: 'still-here', title: 'Still here'.replace(' ', ' '), summary: 'An "old" item &unknown; stays.' },
    },
  },
  {
    name: 'atom',
    bytes: utf8(ATOM),
    expect: {
      kind: 'feed',
      format: 'atom',
      title: 'Atom <Example>',
      count: 2,
      first: {
        id: 'relative-links',
        guid: 'tag:atom.example.org,2026:entry-1',
        title: 'Relative <links>',
        // Relative links resolve against the feed's own address (Atom: the document's URI).
        link: 'https://feed.example.com/2026/11/relative-links',
        published: '2026-11-28T14:00:00.000Z',
        updated: '2026-11-28T10:00:00.000Z',
        author: 'Feed Author',
        summary: 'Short',
        content: 'Para one.\n\nPara two',
        categories: ['Notes', 'atom'],
        image: 'https://atom.example.org/cover.png',
        enclosure: undefined,
      },
    },
  },
  {
    name: 'youtube-atom',
    bytes: utf8(YOUTUBE),
    expect: {
      kind: 'feed',
      format: 'atom',
      title: 'Example Channel',
      count: 1,
      first: {
        id: 'watch-v-abcdef12345',
        guid: 'yt:video:abcDEF12345',
        link: 'https://www.youtube.com/watch?v=abcDEF12345',
        summary: 'Line one of the description.\nLine two.',
        image: 'https://i1.ytimg.com/vi/abcDEF12345/hqdefault.jpg',
        published: '2026-11-20T15:00:06.000Z',
      },
    },
  },
  { name: 'billion-laughs', bytes: utf8(BILLION_LAUGHS), expect: { kind: 'problem', code: 'entity-declaration', line: 2 } },
  { name: 'xxe', bytes: utf8(XXE), expect: { kind: 'problem', code: 'entity-declaration', line: 2 } },
  { name: 'doctype-subset', bytes: utf8(EXTERNAL_PARAMETER), expect: { kind: 'problem', code: 'doctype-subset', line: 2 } },
  { name: 'entity-outside-doctype', bytes: utf8('<rss><!ENTITY x "y"><channel/></rss>'), expect: { kind: 'problem', code: 'entity-declaration' } },
  { name: 'deep-nesting', bytes: utf8('<rss>' + '<a>'.repeat(40) + '</a>'.repeat(40) + '</rss>'), expect: { kind: 'problem', code: 'too-deep' } },
  { name: 'huge-attribute', bytes: utf8(`<rss version="${'9'.repeat(5000)}"><channel/></rss>`), expect: { kind: 'problem', code: 'attribute-too-long' } },
  {
    name: 'many-attributes',
    bytes: utf8(`<rss ${Array.from({ length: 40 }, (_, index) => `a${index}="1"`).join(' ')}><channel/></rss>`),
    expect: { kind: 'problem', code: 'too-many-attributes' },
  },
  { name: 'long-name', bytes: utf8(`<${'n'.repeat(200)}/>`), expect: { kind: 'problem', code: 'name-too-long' } },
  {
    name: 'invalid-utf8',
    bytes: new Uint8Array([0x3c, 0x72, 0x73, 0x73, 0x3e, 0xc3, 0x28, 0x3c, 0x2f, 0x72, 0x73, 0x73, 0x3e]),
    expect: { kind: 'problem', code: 'not-utf8' },
  },
  {
    name: 'nul',
    bytes: utf8('<rss version="2.0">\n<channel><title>a\u0000b</title></channel></rss>'),
    expect: { kind: 'problem', code: 'bad-character', line: 2 },
  },
  { name: 'nul-reference', bytes: utf8('<rss><channel><title>&#0;</title></channel></rss>'), expect: { kind: 'problem', code: 'bad-character' } },
  { name: 'surrogate-reference', bytes: utf8('<rss><channel><title>&#xD800;</title></channel></rss>'), expect: { kind: 'problem', code: 'bad-character' } },
  { name: 'utf16-bom', bytes: new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x72, 0x00]), expect: { kind: 'problem', code: 'other-encoding' } },
  {
    name: 'latin1-declared',
    bytes: new Uint8Array([...utf8('<?xml version="1.0" encoding="ISO-8859-1"?><rss><channel><title>Caf'), 0xe9, ...utf8('</title></channel></rss>')]),
    expect: { kind: 'problem', code: 'other-encoding' },
  },
  { name: 'mismatched', bytes: utf8('<rss><channel></rss></channel>'), expect: { kind: 'problem', code: 'malformed', line: 1 } },
  { name: 'unclosed', bytes: utf8('<rss><channel><title>x</title>'), expect: { kind: 'problem', code: 'malformed' } },
  { name: 'two-roots', bytes: utf8('<rss/><rss/>'), expect: { kind: 'problem', code: 'malformed' } },
  { name: 'empty', bytes: utf8(''), expect: { kind: 'problem', code: 'malformed' } },
  { name: 'text-before-root', bytes: utf8('hello <rss/>'), expect: { kind: 'problem', code: 'malformed' } },
  { name: 'html-page', bytes: utf8('<html><head><title>Site</title></head><body><p>Hi</p></body></html>'), expect: { kind: 'problem', code: 'not-a-feed' } },
  { name: 'html-void-tags', bytes: utf8('<!doctype html><html><body><br><img src=x></body></html>'), expect: { kind: 'problem', code: 'malformed' } },
  { name: 'json', bytes: utf8('{"items":[]}'), expect: { kind: 'problem', code: 'malformed' } },
  { name: 'rss-without-channel', bytes: utf8('<rss version="2.0"/>'), expect: { kind: 'problem', code: 'not-a-feed' } },
  { name: 'duplicate-attribute', bytes: utf8('<rss a="1" a="2"/>'), expect: { kind: 'problem', code: 'malformed' } },
  { name: 'lt-in-attribute', bytes: utf8('<rss a="<"/>'), expect: { kind: 'problem', code: 'malformed' } },
  { name: 'too-many-items', bytes: utf8(items(1001)), expect: { kind: 'problem', code: 'too-many-items' } },
  {
    name: 'items-at-bound',
    bytes: utf8(items(1000)),
    expect: { kind: 'feed', format: 'rss', title: 'Many', count: 1000, first: { id: 'item-0', title: 'Item 0' } },
  },
  {
    name: 'hostile-links',
    bytes: utf8(
      '<rss version="2.0"><channel><title>x</title><item><title>Bad links</title><link>javascript:alert(1)</link>' +
        '<enclosure url="data:image/png;base64,AA" type="image/png"/><description>&lt;img src="javascript:x"&gt;</description></item></channel></rss>',
    ),
    expect: { kind: 'feed', format: 'rss', title: 'x', count: 1, first: { id: 'bad-links', link: undefined, image: undefined, enclosure: undefined } },
  },
  {
    name: 'duplicate-links',
    bytes: utf8(
      '<rss><channel><title>d</title><item><title>A</title><link>https://d.example/post</link></item><item><title>B</title><link>https://d.example/post</link></item></channel></rss>',
    ),
    expect: { kind: 'feed', format: 'rss', title: 'd', count: 2, first: { id: 'post' } },
  },
];

/** Every case's bytes, as one list, for suites that only need inputs. */
export function corpusInputs(): readonly Uint8Array[] {
  return FEED_CORPUS.map((each) => each.bytes);
}

export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// Pieces that matter to XML and feeds, weighted toward the ones that break naive readers.
const PIECES = [
  '<',
  '>',
  '</',
  '/>',
  '<item>',
  '</item>',
  '<title>',
  '</title>',
  '<rss version="2.0"><channel>',
  '</channel></rss>',
  '<feed xmlns="http://www.w3.org/2005/Atom">',
  '</feed>',
  '<entry>',
  '</entry>',
  '<![CDATA[',
  ']]>',
  '<!--',
  '-->',
  '<!DOCTYPE x>',
  '<!ENTITY',
  '&amp;',
  '&#',
  '&#x1F600;',
  '&nbsp;',
  '&',
  ';',
  '"',
  "'",
  '=',
  ' ',
  '\n',
  'a',
  'é',
  '🙂',
  'xmlns:dc="http://purl.org/dc/elements/1.1/"',
  '<dc:creator>',
  '</dc:creator>',
  '<link>https://x.example/a</link>',
  'javascript:',
  '\u0000',
];

/** Random XML-ish text: mostly broken, sometimes a feed, never large. */
export function randomFeedText(piecesMax: number, random: () => number): string {
  const count = Math.floor(random() * piecesMax);
  let text = '';
  for (let index = 0; index < count; index += 1) {
    text += PIECES[Math.floor(random() * PIECES.length)] ?? '';
  }
  return text;
}

/** A valid feed with random items, to check reading stays total on well-formed input. */
export function randomValidFeed(random: () => number): string {
  const count = Math.floor(random() * 8);
  const words = ['alpha', 'beta', 'gamma &amp; delta', '&lt;b&gt;bold&lt;/b&gt;', 'café', '🙂', 'x'];
  const pick = () => words[Math.floor(random() * words.length)] ?? 'x';
  const itemsText = Array.from(
    { length: count },
    (_, index) =>
      `<item><title>${pick()} ${index}</title><link>https://r.example/${pick().replace(/[^a-z]/g, '')}/${index}</link><description>${pick()}</description><pubDate>Mon, ${(index % 28) + 1} Nov 2026 10:00:00 GMT</pubDate></item>`,
  ).join('');
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>${pick()}</title>${itemsText}</channel></rss>`;
}
