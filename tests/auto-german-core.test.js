const test = require("node:test");
const assert = require("node:assert/strict");

const core = require("../chromium/auto-german-core.js");

function option(value, text, extra = {}) {
  return {
    disabled: false,
    textContent: text,
    value,
    ...extra,
  };
}

function select(...options) {
  return { options };
}

test("finds German audio by Language Reactor language code", () => {
  const german = option("80014312|A:2:1;2;de;0;0;0;", "German");
  const result = core.findGermanAudioOption(
    select(
      option("80014312|A:2:1;2;en;0;0;0;", "English [Original]"),
      german
    )
  );

  assert.equal(result, german);
  assert.equal(core.hasGermanLanguageCode(german), true);
});

test("prefers German ASR Pro subtitles over native German subtitles", () => {
  const nativeGerman = option(
    "80014312|T:2:1;1;de;0;0;0;0;",
    "German (CC)"
  );
  const asrGerman = option(
    "80014312|ASR_A:2:1;2;de;0;0;0;",
    "[ASR] [Pro] German"
  );

  const result = core.findGermanSubtitleOptions(
    select(nativeGerman, asrGerman)
  );

  assert.equal(result.asr, asrGerman);
  assert.equal(result.standard, nativeGerman);
  assert.equal(core.isAsrOption(asrGerman), true);
});

test("prefers simple German over German CC as the standard fallback", () => {
  const germanCc = option("title|T:2:1;1;de;0;0;0;0;", "German (CC)");
  const simpleGerman = option("title|T:2:1;2;de;0;0;0;0;", "German");

  const result = core.findGermanSubtitleOptions(
    select(germanCc, simpleGerman)
  );

  assert.equal(result.asr, null);
  assert.equal(result.standard, simpleGerman);
});

test("uses German CC when it is the only non-ASR German subtitle", () => {
  const germanCc = option("title|T:2:1;1;de;0;0;0;0;", "German (CC)");
  const result = core.findGermanSubtitleOptions(
    select(
      option("title|T:2:1;1;en;0;0;0;0;", "English (CC)"),
      germanCc
    )
  );

  assert.equal(result.asr, null);
  assert.equal(result.standard, germanCc);
});

test("ignores disabled and non-German tracks", () => {
  const result = core.findGermanSubtitleOptions(
    select(
      option("title|ASR_A:2:1;2;en;0;0;0;", "[ASR] [Pro] English"),
      option("title|T:2:1;1;de;0;0;0;0;", "German", { disabled: true })
    )
  );

  assert.deepEqual(result, { asr: null, standard: null });
});
