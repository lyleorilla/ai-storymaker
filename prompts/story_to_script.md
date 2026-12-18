# Story-to-Script Prompt & Examples

Use `SYSTEM_PROMPT` and `buildUserPrompt()` in `src/pipeline/prompts.ts` to convert a short story premise into a `StoryScript` JSON matching `src/pipeline/script.schema.json`.

## Example 1: The Last Clockmaker (30s, ~55 words)

**Story:** An aging clockmaker in a quiet mountain town repairs one final pocket watch before passing his workshop to his apprentice.

```json
{
  "title": "The Last Clockmaker",
  "duration": 30,
  "mood": "warm",
  "beats": [
    {
      "id": "b1",
      "narration": "High above the valley, Arthur wound his final brass pocket watch.",
      "set": "clock_workshop",
      "light": "amber_lamp",
      "cast": ["arthur"],
      "crowd": 0,
      "shot": "establishing"
    },
    {
      "id": "b2",
      "narration": "Dust danced in the lamplight as tiny gears clicked into place.",
      "set": "clock_workshop",
      "light": "amber_lamp",
      "cast": ["arthur"],
      "crowd": 0,
      "shot": "close",
      "badge": "FINAL PIECE"
    },
    {
      "id": "b3",
      "narration": "Outside, the evening train whistled, carrying his apprentice up the hill.",
      "set": "mountain_station",
      "light": "dusk_blue",
      "cast": ["elena"],
      "crowd": 4,
      "shot": "wide"
    },
    {
      "id": "b4",
      "narration": "Arthur placed the ticking watch in Elena's hands and smiled.",
      "set": "clock_workshop",
      "light": "amber_lamp",
      "cast": ["arthur", "elena"],
      "crowd": 0,
      "shot": "medium",
      "kick": true
    }
  ]
}
```

## Example 2: Signal from Sector 9 (30s, ~56 words)

**Story:** A lone radio operator at an Arctic weather station picks up an unexpected distress beacon and guides a rescue team through the storm.

```json
{
  "title": "Signal from Sector 9",
  "duration": 30,
  "mood": "tense",
  "beats": [
    {
      "id": "b1",
      "narration": "Static filled the Arctic cabin as Nadia tuned the shortwave dial.",
      "set": "arctic_outpost",
      "light": "console_green",
      "cast": ["nadia"],
      "crowd": 0,
      "shot": "medium"
    },
    {
      "id": "b2",
      "narration": "A faint Morse pulse cut through the gale from Sector Nine.",
      "set": "arctic_outpost",
      "light": "console_green",
      "cast": ["nadia"],
      "crowd": 0,
      "shot": "close",
      "flash": true,
      "badge": "SOS"
    },
    {
      "id": "b3",
      "narration": "She radioed the coordinates to the snowcat team waiting outside.",
      "set": "snow_ridge",
      "light": "storm_flood",
      "cast": ["nadia", "rescue_lead"],
      "crowd": 3,
      "shot": "wide"
    },
    {
      "id": "b4",
      "narration": "Headlights pierced the blizzard, locking onto the beacon just in time.",
      "set": "snow_ridge",
      "light": "storm_flood",
      "cast": ["rescue_lead"],
      "crowd": 3,
      "shot": "tracking",
      "mood": "hopeful",
      "kick": true
    }
  ]
}
```

