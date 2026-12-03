// Lookups that let a request choose only among what a test declared.
//
// Goal: stand-in servers route a request's path or query to a page or handler
// from a plain object. Indexing that object with request text reaches its
// prototype too (`/constructor`, `?shape=__proto__`), and echoing a query value
// into a page reflects whatever the request sent. A test server should answer
// for the names it declared and nothing else.
//
// Method: `ownValue` reads a key through a Map of the record's own entries, so
// inherited names are never found; `oneOf` returns the declared value equal to
// the requested one, never the requested text itself, so what is echoed back
// is always the test's own string.
'use strict';

/** The record's own value at `key`, or undefined: never an inherited property. */
function ownValue(record, key) {
  if (typeof record !== 'object' || record === null) {
    throw new Error('ownValue: expected a record');
  }
  return new Map(Object.entries(record)).get(key);
}

/** The entry of `allowed` equal to `value`, or undefined when there is none. */
function oneOf(allowed, value) {
  if (!Array.isArray(allowed)) {
    throw new Error('oneOf: expected an array of allowed values');
  }
  return allowed.find((each) => each === value);
}

module.exports = { oneOf, ownValue };
