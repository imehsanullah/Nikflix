const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const core = require("../chromium/auto-german-core.js");

class FakeSelect {
  constructor(id, options, selectedIndex = 0) {
    this.id = id;
    this.options = options;
    this.selectedIndex = selectedIndex;
    this.nextElementSibling = null;
  }
}

class FakeClassList {
  constructor(classNames = []) {
    this.values = new Set(classNames);
  }

  add(className) {
    this.values.add(className);
  }

  contains(className) {
    return this.values.has(className);
  }

  remove(className) {
    this.values.delete(className);
  }
}

class FakeSelect2 {
  constructor(select, isSettingsOpen, onApplied) {
    this.interactions = [];
    this.isOpen = false;
    this.resultsId = `select2-${select.id}-results`;

    this.selection = {
      dispatchEvent: (event) => {
        this.interactions.push(`selection:${event.type}`);
        if (event.type === "mousedown") this.isOpen = true;
        return true;
      },
      getBoundingClientRect: () =>
        isSettingsOpen()
          ? { height: 28, width: 230 }
          : { height: 0, width: 0 },
    };

    this.resultOptions = select.options.map((trackOption, index) => {
      const result = {
        classList: new FakeClassList(
          index === select.selectedIndex
            ? ["select2-results__option--selected"]
            : []
        ),
        getAttribute(attribute) {
          if (attribute === "data-select2-id") {
            return `select2-data-select2-${select.id}-result-test-${trackOption.value}`;
          }
          return null;
        },
        getBoundingClientRect: () =>
          this.isOpen
            ? { height: 28, width: 230 }
            : { height: 0, width: 0 },
        id: `select2-${select.id}-result-test-${trackOption.value}`,
        isConnected: true,
      };

      result.dispatchEvent = (event) => {
        this.interactions.push(`result:${trackOption.value}:${event.type}`);

        if (event.type !== "mouseup") return true;

        // This is the Select2 behavior that exposed the original bug: clicking
        // an option already marked as selected only closes the menu.
        if (
          result.classList.contains("select2-results__option--selected")
        ) {
          this.isOpen = false;
          return true;
        }

        select.selectedIndex = index;
        for (const candidate of this.resultOptions) {
          candidate.classList.remove("select2-results__option--selected");
        }
        result.classList.add("select2-results__option--selected");
        onApplied(trackOption);
        this.isOpen = false;
        return true;
      };

      return result;
    });

    this.results = {
      getAttribute: (attribute) => {
        if (attribute === "aria-hidden") {
          return this.isOpen ? "false" : "true";
        }
        return null;
      },
      querySelectorAll: (selector) =>
        selector === '[role="option"]' ? this.resultOptions : [],
    };

    select.nextElementSibling = {
      querySelector: (selector) =>
        selector === '.select2-selection[role="combobox"]'
          ? this.selection
          : null,
    };
  }
}

function option(value, text) {
  return { disabled: false, textContent: text, value };
}

function audioOptions(watchId) {
  return [
    option(`${watchId}|A:2:1;2;en;0;0;0;`, "English [Original]"),
    option(`${watchId}|A:2:1;2;de;0;0;0;`, "German"),
  ];
}

function subtitleOptions(watchId) {
  return [
    option("noneTrack", "Off"),
    option(`${watchId}|T:2:1;1;de;0;0;0;0;`, "German (CC)"),
    option(`${watchId}|ASR_A:2:1;2;de;0;0;0;`, "[ASR] [Pro] German"),
  ];
}

test("Auto German uses Select2 immediately and waits for each new video's tracks", async () => {
  const audioSelect = new FakeSelect(
    "lln-NAL-dropdown",
    audioOptions("80014312"),
    1
  );
  const subtitleSelect = new FakeSelect(
    "lln-NSL-dropdown",
    subtitleOptions("80014312"),
    2
  );
  const storedValues = {};
  const appliedTracks = {
    audio: "80014312|A:2:1;2;en;0;0;0;",
    subtitle: "noneTrack",
  };
  let storageChangeListener = null;
  let intervalCallback = null;
  let settingsOpen = false;
  let settingsOpenClicks = 0;
  let settingsCloseClicks = 0;
  let audioSelect2 = new FakeSelect2(
    audioSelect,
    () => settingsOpen,
    (trackOption) => {
      appliedTracks.audio = trackOption.value;
    }
  );
  let subtitleSelect2 = new FakeSelect2(
    subtitleSelect,
    () => settingsOpen,
    (trackOption) => {
      appliedTracks.subtitle = trackOption.value;
    }
  );
  const settingsButton = {
    click() {
      settingsOpen = true;
      settingsOpenClicks += 1;
    },
  };
  const settingsCloseButton = {
    click() {
      settingsOpen = false;
      settingsCloseClicks += 1;
    },
    getBoundingClientRect() {
      return { height: 36, width: 90 };
    },
    textContent: "Close",
  };

  const context = vm.createContext({
    chrome: {
      runtime: { lastError: null },
      storage: {
        local: {
          get(_keys, callback) {
            callback({ autoGermanEnabled: false });
          },
          set(values, callback) {
            Object.assign(storedValues, values);
            callback?.();
          },
        },
        onChanged: {
          addListener(listener) {
            storageChangeListener = listener;
          },
        },
      },
    },
    console,
    document: {
      documentElement: {},
      querySelector(selector) {
        if (selector === ".lln-options-btn") return settingsButton;
        if (selector === "#lln-NAL-dropdown") {
          return audioSelect;
        }
        if (selector === "#lln-NSL-dropdown") {
          return subtitleSelect;
        }
        return null;
      },
      getElementById(id) {
        if (id === audioSelect2.resultsId) return audioSelect2.results;
        if (id === subtitleSelect2.resultsId) return subtitleSelect2.results;
        return null;
      },
      querySelectorAll(selector) {
        if (selector === ".lln-btn.lln-close-modal" && settingsOpen) {
          return [settingsCloseButton];
        }
        return [];
      },
    },
    MouseEvent: class FakeMouseEvent {
      constructor(type, options) {
        this.type = type;
        Object.assign(this, options);
      }
    },
    globalThis: null,
    NikflixAutoGermanCore: core,
    window: {
      addEventListener() {},
      location: {
        href: "https://www.netflix.com/watch/80014312",
      },
      setInterval(callback) {
        intervalCallback = callback;
        return 1;
      },
      setTimeout,
    },
  });
  context.globalThis = context;

  const runtimePath = path.join(
    __dirname,
    "..",
    "chromium",
    "auto-german.js"
  );
  vm.runInContext(fs.readFileSync(runtimePath, "utf8"), context);

  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(
    audioSelect.options[audioSelect.selectedIndex].textContent,
    "German"
  );
  assert.equal(appliedTracks.audio, "80014312|A:2:1;2;en;0;0;0;");
  assert.equal(appliedTracks.subtitle, "noneTrack");

  storageChangeListener(
    {
      autoGermanEnabled: {
        oldValue: false,
        newValue: true,
      },
    },
    "local"
  );

  await new Promise((resolve) => setTimeout(resolve, 1400));

  assert.equal(audioSelect.options[audioSelect.selectedIndex].textContent, "German");
  assert.equal(
    subtitleSelect.options[subtitleSelect.selectedIndex].textContent,
    "[ASR] [Pro] German"
  );
  assert.equal(appliedTracks.audio, "80014312|A:2:1;2;de;0;0;0;");
  assert.equal(
    appliedTracks.subtitle,
    "80014312|ASR_A:2:1;2;de;0;0;0;"
  );
  assert.deepEqual(audioSelect2.interactions, [
    "selection:mousedown",
    "selection:mouseup",
    "selection:click",
    "result:80014312|A:2:1;2;de;0;0;0;:mousedown",
    "result:80014312|A:2:1;2;de;0;0;0;:mouseup",
    "result:80014312|A:2:1;2;de;0;0;0;:click",
  ]);
  assert.deepEqual(subtitleSelect2.interactions, [
    "selection:mousedown",
    "selection:mouseup",
    "selection:click",
    "result:80014312|ASR_A:2:1;2;de;0;0;0;:mousedown",
    "result:80014312|ASR_A:2:1;2;de;0;0;0;:mouseup",
    "result:80014312|ASR_A:2:1;2;de;0;0;0;:click",
  ]);
  assert.equal(settingsOpenClicks, 1);
  assert.equal(settingsCloseClicks, 1);
  assert.equal(settingsOpen, false);
  assert.equal(storedValues.autoGermanLastStatus.state, "applied");
  assert.equal(storedValues.autoGermanLastStatus.subtitleKind, "asr-pro");

  // Netflix changes the watch URL before Language Reactor replaces the prior
  // episode's option values. Auto German must wait for the matching values and
  // apply without another toggle click.
  context.window.location.href =
    "https://www.netflix.com/watch/80014313";
  appliedTracks.audio = "80014313|A:2:1;2;en;0;0;0;";
  appliedTracks.subtitle = "noneTrack";
  intervalCallback();

  await new Promise((resolve) => setTimeout(resolve, 400));

  audioSelect.options = audioOptions("80014313");
  audioSelect.selectedIndex = 0;
  subtitleSelect.options = subtitleOptions("80014313");
  subtitleSelect.selectedIndex = 0;
  audioSelect2 = new FakeSelect2(
    audioSelect,
    () => settingsOpen,
    (trackOption) => {
      appliedTracks.audio = trackOption.value;
    }
  );
  subtitleSelect2 = new FakeSelect2(
    subtitleSelect,
    () => settingsOpen,
    (trackOption) => {
      appliedTracks.subtitle = trackOption.value;
    }
  );

  await new Promise((resolve) => setTimeout(resolve, 1600));

  assert.equal(appliedTracks.audio, "80014313|A:2:1;2;de;0;0;0;");
  assert.equal(
    appliedTracks.subtitle,
    "80014313|ASR_A:2:1;2;de;0;0;0;"
  );
  assert.equal(settingsOpenClicks, 2);
  assert.equal(settingsCloseClicks, 2);
  assert.equal(settingsOpen, false);
  assert.equal(storedValues.autoGermanLastStatus.state, "applied");
  assert.equal(storedValues.autoGermanLastStatus.watchId, "80014313");
});
