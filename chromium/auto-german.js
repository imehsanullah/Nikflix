(function initializeNikflixAutoGerman() {
  "use strict";

  const core = globalThis.NikflixAutoGermanCore;
  if (!core) {
    console.error("[Nikflix Auto German] Core module is unavailable.");
    return;
  }

  const ENABLED_STORAGE_KEY = "autoGermanEnabled";
  const STATUS_STORAGE_KEY = "autoGermanLastStatus";
  const AUDIO_SELECT_SELECTOR = "#lln-NAL-dropdown";
  const SUBTITLE_SELECT_SELECTOR = "#lln-NSL-dropdown";
  const SETTINGS_BUTTON_SELECTOR = ".lln-options-btn";
  const SETTINGS_CLOSE_SELECTOR = ".lln-btn.lln-close-modal";
  const WATCH_URL_PATTERN = /^https:\/\/www\.netflix\.com\/watch\/(\d+)/;
  const POLL_INTERVAL_MS = 250;
  const SETTINGS_WAIT_MS = 15000;
  const AUDIO_WAIT_MS = 15000;
  const AUDIO_OPTION_GRACE_PERIOD_MS = 2000;
  const SUBTITLE_WAIT_MS = 30000;
  const ASR_GRACE_PERIOD_MS = 5000;
  const AUDIO_SETTLE_MS = 600;
  const SELECT2_RESULT_WAIT_MS = 3000;
  const SELECT2_SELECTED_CLASS = "select2-results__option--selected";

  let enabled = true;
  let activeRunToken = 0;
  let runningWatchId = null;
  let lastSeenWatchId = null;
  let lastCompletedWatchId = null;
  let lastAppliedWatchId = null;

  function getWatchId() {
    return window.location.href.match(WATCH_URL_PATTERN)?.[1] || null;
  }

  function optionBelongsToWatch(option, watchId) {
    return core.optionValue(option).startsWith(`${watchId}|`);
  }

  function getOptionsForWatch(select, watchId) {
    return Array.from(select?.options || []).filter((option) =>
      optionBelongsToWatch(option, watchId)
    );
  }

  function isRunCurrent(token, watchId) {
    return enabled && token === activeRunToken && watchId === getWatchId();
  }

  function sleep(milliseconds) {
    return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
  }

  function publishStatus(state, details = {}) {
    const status = {
      state,
      watchId: getWatchId(),
      ...details,
    };

    chrome.storage.local.set({ [STATUS_STORAGE_KEY]: status }, () => {
      if (chrome.runtime.lastError) {
        console.debug(
          "[Nikflix Auto German] Could not persist status:",
          chrome.runtime.lastError.message
        );
      }
    });
  }

  function isVisible(element) {
    if (!element) return false;
    const rect = element.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getSelect2Selection(select) {
    return (
      select?.nextElementSibling?.querySelector?.(
        '.select2-selection[role="combobox"]'
      ) || null
    );
  }

  function languageReactorSelectorsAreInteractive() {
    const audioSelect = document.querySelector(AUDIO_SELECT_SELECTOR);
    const subtitleSelect = document.querySelector(SUBTITLE_SELECT_SELECTOR);

    return (
      isVisible(getSelect2Selection(audioSelect)) &&
      isVisible(getSelect2Selection(subtitleSelect))
    );
  }

  function dispatchMouseSequence(element) {
    const eventOptions = {
      bubbles: true,
      cancelable: true,
      button: 0,
      view: window,
    };

    element.dispatchEvent(
      new MouseEvent("mousedown", { ...eventOptions, buttons: 1 })
    );
    element.dispatchEvent(
      new MouseEvent("mouseup", { ...eventOptions, buttons: 0 })
    );
    element.dispatchEvent(
      new MouseEvent("click", { ...eventOptions, buttons: 0 })
    );
  }

  function getSelect2Results(select) {
    if (!select?.id) return null;
    return document.getElementById(`select2-${select.id}-results`);
  }

  function findSelect2Result(select, optionValue) {
    const results = getSelect2Results(select);
    if (!results || results.getAttribute("aria-hidden") === "true") return null;

    return Array.from(results.querySelectorAll('[role="option"]')).find(
      (result) => {
        const id = String(result.id || "");
        const dataId = String(result.getAttribute("data-select2-id") || "");
        return id.endsWith(optionValue) || dataId.endsWith(optionValue);
      }
    );
  }

  async function selectOptionThroughLanguageReactor(
    select,
    option,
    token,
    watchId
  ) {
    const selection = getSelect2Selection(select);
    const optionValue = core.optionValue(option);

    if (!selection || !isVisible(selection) || !optionValue) {
      throw new Error("Language Reactor selector is not interactive");
    }

    dispatchMouseSequence(selection);

    const deadline = Date.now() + SELECT2_RESULT_WAIT_MS;
    while (Date.now() < deadline && isRunCurrent(token, watchId)) {
      const result = findSelect2Result(select, optionValue);

      if (result && isVisible(result)) {
        // A previous hidden-select write can make Select2 mark this result as
        // selected even though Language Reactor never handled the track. Let
        // Select2 process it as a real selection so its internal event fires.
        const wasMarkedSelected =
          result.classList?.contains(SELECT2_SELECTED_CLASS) === true;
        if (wasMarkedSelected) {
          result.classList.remove(SELECT2_SELECTED_CLASS);
        }

        dispatchMouseSequence(result);

        if (wasMarkedSelected && result.isConnected) {
          result.classList.add(SELECT2_SELECTED_CLASS);
        }

        return;
      }

      await sleep(POLL_INTERVAL_MS);
    }

    throw new Error("Language Reactor track option did not open");
  }

  function findVisibleSettingsCloseButton() {
    return Array.from(
      document.querySelectorAll(SETTINGS_CLOSE_SELECTOR)
    ).find((element) => {
      const text = String(element.textContent || "").trim();
      return text === "Close" && isVisible(element);
    });
  }

  async function ensureLanguageReactorSettings(token, watchId) {
    if (languageReactorSelectorsAreInteractive()) {
      return false;
    }

    const deadline = Date.now() + SETTINGS_WAIT_MS;
    let openedByNikflix = false;

    while (Date.now() < deadline && isRunCurrent(token, watchId)) {
      if (languageReactorSelectorsAreInteractive()) {
        return openedByNikflix;
      }

      const settingsButton = document.querySelector(SETTINGS_BUTTON_SELECTOR);
      const settingsAlreadyVisible = Boolean(findVisibleSettingsCloseButton());
      if (settingsButton && !settingsAlreadyVisible && !openedByNikflix) {
        settingsButton.click();
        openedByNikflix = true;
      }

      await sleep(POLL_INTERVAL_MS);
    }

    return openedByNikflix;
  }

  function closeLanguageReactorSettings() {
    findVisibleSettingsCloseButton()?.click();
  }

  async function waitForGermanAudio(token, watchId) {
    const deadline = Date.now() + AUDIO_WAIT_MS;
    let optionsFirstSeenAt = null;

    while (Date.now() < deadline && isRunCurrent(token, watchId)) {
      const select = document.querySelector(AUDIO_SELECT_SELECTOR);
      const options = getOptionsForWatch(select, watchId);
      const option = core.findGermanAudioOption({ options });
      if (select && option) return { option, select };

      if (options.length) {
        optionsFirstSeenAt ||= Date.now();
        if (Date.now() - optionsFirstSeenAt >= AUDIO_OPTION_GRACE_PERIOD_MS) {
          return null;
        }
      }

      await sleep(POLL_INTERVAL_MS);
    }

    return null;
  }

  async function waitForGermanSubtitles(token, watchId) {
    const deadline = Date.now() + SUBTITLE_WAIT_MS;
    let fallback = null;
    let fallbackFirstSeenAt = null;

    while (Date.now() < deadline && isRunCurrent(token, watchId)) {
      const select = document.querySelector(SUBTITLE_SELECT_SELECTOR);
      const watchOptions = getOptionsForWatch(select, watchId);
      const options = core.findGermanSubtitleOptions({
        options: watchOptions,
      });

      if (select && options.asr) {
        return { option: options.asr, select };
      }

      if (select && options.standard) {
        fallback = { option: options.standard, select };
        fallbackFirstSeenAt ||= Date.now();

        if (Date.now() - fallbackFirstSeenAt >= ASR_GRACE_PERIOD_MS) {
          return fallback;
        }
      }

      await sleep(POLL_INTERVAL_MS);
    }

    return fallback;
  }

  function getSelectedOption(selector) {
    const select = document.querySelector(selector);
    return select?.options?.[select.selectedIndex] || null;
  }

  function selectedTracksAreGermanForWatch(watchId) {
    const audioOption = getSelectedOption(AUDIO_SELECT_SELECTOR);
    const subtitleOption = getSelectedOption(SUBTITLE_SELECT_SELECTOR);

    return (
      optionBelongsToWatch(audioOption, watchId) &&
      core.hasGermanLanguageCode(audioOption) &&
      optionBelongsToWatch(subtitleOption, watchId) &&
      core.isGermanOption(subtitleOption)
    );
  }

  async function applyAutoGerman(watchId) {
    const token = ++activeRunToken;
    let openedSettingsByNikflix = false;
    runningWatchId = watchId;
    publishStatus("waiting");

    try {
      openedSettingsByNikflix = await ensureLanguageReactorSettings(
        token,
        watchId
      );
      if (!isRunCurrent(token, watchId)) return;

      const audioResult = await waitForGermanAudio(token, watchId);
      if (!isRunCurrent(token, watchId)) return;

      if (audioResult) {
        await selectOptionThroughLanguageReactor(
          audioResult.select,
          audioResult.option,
          token,
          watchId
        );
        await sleep(AUDIO_SETTLE_MS);
      }

      const subtitleResult = await waitForGermanSubtitles(token, watchId);
      if (!isRunCurrent(token, watchId)) return;

      if (subtitleResult) {
        await selectOptionThroughLanguageReactor(
          subtitleResult.select,
          subtitleResult.option,
          token,
          watchId
        );
        await sleep(POLL_INTERVAL_MS);
      }

      if (!isRunCurrent(token, watchId)) return;

      const selectedAudioOption = getSelectedOption(AUDIO_SELECT_SELECTOR);
      const selectedSubtitleOption = getSelectedOption(
        SUBTITLE_SELECT_SELECTOR
      );
      const audioIsGerman =
        optionBelongsToWatch(selectedAudioOption, watchId) &&
        core.hasGermanLanguageCode(selectedAudioOption);
      const subtitleIsGerman =
        optionBelongsToWatch(selectedSubtitleOption, watchId) &&
        core.isGermanOption(selectedSubtitleOption);

      lastCompletedWatchId = watchId;

      if (audioIsGerman && subtitleIsGerman) {
        lastAppliedWatchId = watchId;
        const subtitleKind = core.isAsrOption(selectedSubtitleOption)
          ? "asr-pro"
          : "standard";
        publishStatus("applied", { subtitleKind });
        console.info(
          "[Nikflix Auto German] Applied:",
          core.optionText(selectedAudioOption),
          core.optionText(selectedSubtitleOption)
        );
      } else {
        lastAppliedWatchId = null;
        publishStatus("partial", {
          message: !audioIsGerman
            ? "German audio is unavailable for this title"
            : "German subtitles are unavailable for this title",
        });
      }
    } catch (error) {
      if (!isRunCurrent(token, watchId)) return;

      lastCompletedWatchId = watchId;
      lastAppliedWatchId = null;
      publishStatus("error", {
        message: error instanceof Error ? error.message : String(error),
      });
      console.error("[Nikflix Auto German] Selection failed:", error);
    } finally {
      if (openedSettingsByNikflix && isRunCurrent(token, watchId)) {
        closeLanguageReactorSettings();
      }

      if (runningWatchId === watchId) {
        runningWatchId = null;
      }
    }
  }

  function evaluateCurrentPage() {
    const watchId = getWatchId();

    if (!enabled) {
      lastSeenWatchId = watchId;
      return;
    }

    if (!watchId) {
      if (lastSeenWatchId) {
        activeRunToken += 1;
        runningWatchId = null;
      }
      lastSeenWatchId = null;
      lastCompletedWatchId = null;
      lastAppliedWatchId = null;
      return;
    }

    if (watchId !== lastSeenWatchId) {
      activeRunToken += 1;
      runningWatchId = null;
      lastSeenWatchId = watchId;
      lastCompletedWatchId = null;
      lastAppliedWatchId = null;
    }

    if (
      runningWatchId !== watchId &&
      lastAppliedWatchId === watchId &&
      !selectedTracksAreGermanForWatch(watchId)
    ) {
      lastCompletedWatchId = null;
      lastAppliedWatchId = null;
    }

    if (runningWatchId !== watchId && lastCompletedWatchId !== watchId) {
      applyAutoGerman(watchId);
    }
  }

  function setEnabled(nextEnabled) {
    enabled = nextEnabled;
    activeRunToken += 1;
    runningWatchId = null;
    lastCompletedWatchId = null;
    lastAppliedWatchId = null;

    if (enabled) {
      evaluateCurrentPage();
    }
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (
      areaName === "local" &&
      Object.prototype.hasOwnProperty.call(changes, ENABLED_STORAGE_KEY)
    ) {
      setEnabled(changes[ENABLED_STORAGE_KEY].newValue !== false);
    }
  });

  function start() {
    window.addEventListener("popstate", evaluateCurrentPage);
    window.setInterval(evaluateCurrentPage, 1000);
    evaluateCurrentPage();
  }

  chrome.storage.local.get([ENABLED_STORAGE_KEY], (result) => {
    enabled = result[ENABLED_STORAGE_KEY] !== false;
    start();
  });
})();
