(function attachNikflixAutoGermanCore(root, factory) {
  const api = factory();

  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }

  if (root) {
    root.NikflixAutoGermanCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function createCore() {
  "use strict";

  function normalizeText(value) {
    return String(value || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function optionValue(option) {
    return String(option?.value || "");
  }

  function optionText(option) {
    return String(option?.textContent || option?.label || option?.text || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function hasGermanLanguageCode(option) {
    const segments = optionValue(option)
      .toLowerCase()
      .split(/[|;:]/)
      .filter(Boolean);

    return segments.includes("de");
  }

  function isGermanOption(option) {
    const text = normalizeText(optionText(option));
    return hasGermanLanguageCode(option) || /\b(?:german|deutsch)\b/.test(text);
  }

  function isAsrOption(option) {
    const value = optionValue(option);
    const text = optionText(option);
    return /(^|[^a-z])asr(?:_a)?([^a-z]|$)/i.test(value) || /\basr\b/i.test(text);
  }

  function isUsableOption(option) {
    return Boolean(
      option &&
        !option.disabled &&
        optionValue(option) &&
        optionValue(option) !== "noneTrack"
    );
  }

  function optionsFrom(select) {
    return Array.from(select?.options || []).filter(isUsableOption);
  }

  function findGermanAudioOption(select) {
    const candidates = optionsFrom(select).filter(isGermanOption);

    return (
      candidates.find((option) => {
        const text = normalizeText(optionText(option));
        return text === "german" || text === "deutsch";
      }) ||
      candidates.find((option) => {
        const text = normalizeText(optionText(option));
        return !text.includes("audio description") && !text.includes("commentary");
      }) ||
      candidates[0] ||
      null
    );
  }

  function findGermanSubtitleOptions(select) {
    const candidates = optionsFrom(select).filter(isGermanOption);
    const asr = candidates.find(isAsrOption) || null;
    const standardCandidates = candidates.filter((option) => !isAsrOption(option));

    const standard =
      standardCandidates.find((option) => {
        const text = normalizeText(optionText(option));
        return text === "german" || text === "deutsch";
      }) ||
      standardCandidates.find((option) => {
        const text = normalizeText(optionText(option));
        return !text.includes("(cc)") && !text.includes("closed caption");
      }) ||
      standardCandidates[0] ||
      null;

    return { asr, standard };
  }

  return {
    findGermanAudioOption,
    findGermanSubtitleOptions,
    hasGermanLanguageCode,
    isAsrOption,
    isGermanOption,
    optionText,
    optionValue,
  };
});
