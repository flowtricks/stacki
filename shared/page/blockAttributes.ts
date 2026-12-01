// The rest of a `<style>` or `<script>` opening tag that has content. A self-closing one (`<script set:html={data} />`)
// has none, and must not open a block that runs on to a later closing tag over the template between. An arrow's `>` does
// not end the tag.
export const BLOCK_ATTRIBUTES = '(?:[^>=]|=>|=(?!>))*(?<!/)>';
