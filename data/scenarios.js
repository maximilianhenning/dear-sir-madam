window.DSM_DATA = window.DSM_DATA || {};
DSM_DATA.scenarios = {
  "storyStart": "2026-03-02T09:00:00",
  "storyDeadlineWd": 60,
  "endless": {
    "baseSpeed": 140,
    "density": 1.3,
    "allColors": true,
    "profile": {
      "full": 0.38,
      "partial": 0.27,
      "refused": 0.1,
      "not_held": 0.25,
      "extension": 0.35,
      "clarification": 0.15,
      "address": 0.2,
      "holding": 0.25
    }
  },
  "levels": [
    {
      "id": "tutorial",
      "titleKey": "lvl1Title",
      "headlineKey": "lvl1Headline",
      "institution": "European Commission",
      "color": "blue",
      "gaps": 2,
      "baseSpeed": 105,
      "density": 0.8,
      "scripted": true,
      "profile": {
        "full": 0.68,
        "partial": 0.15,
        "refused": 0.06,
        "not_held": 0.11,
        "extension": 0.1,
        "clarification": 0.05,
        "address": 0.1,
        "holding": 0
      }
    },
    {
      "id": "revolving-doors",
      "titleKey": "lvl2Title",
      "headlineKey": "lvl2Headline",
      "institution": "European Commission",
      "color": "blue",
      "gaps": 3,
      "baseSpeed": 125,
      "density": 1,
      "profile": {
        "full": 0.42,
        "partial": 0.25,
        "refused": 0.1,
        "not_held": 0.23,
        "extension": 0.35,
        "clarification": 0.15,
        "address": 0.2,
        "holding": 0.15
      }
    },
    {
      "id": "gas-deal",
      "titleKey": "lvl3Title",
      "headlineKey": "lvl3Headline",
      "institution": "European External Action Service",
      "color": "magenta",
      "gaps": 3,
      "baseSpeed": 145,
      "density": 1.15,
      "profile": {
        "full": 0.38,
        "partial": 0.25,
        "refused": 0.1,
        "not_held": 0.27,
        "extension": 0.35,
        "clarification": 0.15,
        "address": 0.2,
        "holding": 0.25
      }
    },
    {
      "id": "secret-drawers",
      "titleKey": "lvl4Title",
      "headlineKey": "lvl4Headline",
      "institution": "Council of the EU",
      "color": "amber",
      "gaps": 4,
      "baseSpeed": 165,
      "density": 1.3,
      "profile": {
        "full": 0.28,
        "partial": 0.32,
        "refused": 0.13,
        "not_held": 0.27,
        "extension": 0.45,
        "clarification": 0.2,
        "address": 0.25,
        "holding": 0.45
      }
    },
    {
      "id": "border-files",
      "titleKey": "lvl5Title",
      "headlineKey": "lvl5Headline",
      "institution": "Frontex",
      "color": "magenta",
      "gaps": 4,
      "baseSpeed": 190,
      "density": 1.5,
      "profile": {
        "full": 0.22,
        "partial": 0.32,
        "refused": 0.16,
        "not_held": 0.3,
        "extension": 0.5,
        "clarification": 0.2,
        "address": 0.3,
        "holding": 0.5
      }
    },
    {
      "id": "deadline-rush",
      "titleKey": "lvl6Title",
      "headlineKey": "lvl6Headline",
      "institution": "All three institutions",
      "color": "blue",
      "gaps": 4,
      "baseSpeed": 220,
      "density": 1.8,
      "allColors": true,
      "profile": {
        "full": 0.38,
        "partial": 0.22,
        "refused": 0.13,
        "not_held": 0.27,
        "extension": 0.4,
        "clarification": 0.2,
        "address": 0.25,
        "holding": 0.4
      }
    }
  ]
};
