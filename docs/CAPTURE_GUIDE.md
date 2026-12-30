# Filming a match for PULSE

One camera per court, recording to its own card. After play, the files are copied to the PULSE
computer, which makes the match reports. No internet is needed at the court.

## 1. Before the event

- [ ] One camera per filmed court, plus one spare. Mains power, or a power bank that lasts the day.
- [ ] Card space: about **3.6 GB per hour** at 1080p60 and 8 Mbps. Many cameras record at a higher
      bitrate, so test one hour first.
- [ ] An external drive for the recordings (`PULSE_MEDIA`). Keep at least 100 GB free.
- [ ] The venue has agreed to filming, and the notice in section 6 is printed.
- [ ] Players know they can turn on video stats in their profile. Clips need **all four** players.

## 2. Mounting

| | |
|---|---|
| Where | Behind the **back glass**, on the centre line of the court |
| Height | As high as the structure allows, 3.5 m or more. Low cameras hide the far players |
| View | The whole court floor: both side walls, the net and the far back wall. The near corners matter too |
| Glass | Shoot over the glass if you can. If not, put the lens close to clean glass, with no light behind you |
| Fixing | A clamp, not a tripod people can bump. **If the camera moves, the court must be calibrated again** |

## 3. Settings

- 1080p, **60 fps**, fixed zoom, landscape.
- **Lock focus and exposure** with players on court and the lights on. Shutter 1/250 s or faster if the light allows.
- Turn off stabilisation, digital zoom, auto-rotate, HDR and anything drawn on the picture.
- One continuous recording per match. Start before the warm-up, stop after the handshake.
  If the camera splits files, join them without re-encoding (section 5).

## 4. During the match

- Score the match on the PULSE console and **tap every point**, just after it ends. Scoring by games only gives no clips.
- Taps made without internet are fine: the phone's own time is saved.
- Fix a wrong tap with Undo, straight away.
- Write down which team was **nearest the camera in the first game**.

## 5. After play

1. Copy each recording to the PULSE computer as

       PULSE_MEDIA/raw/<match id>/original.mp4

   The match id is on the match's host page, under "Match report from video". Copy the file, do not
   re-export it: editing apps change the frame rate. To join split files:

       ffmpeg -f concat -safe 0 -i list.txt -c copy original.mp4

2. Open one recording and check that the court lines are visible and it runs to the end.
   Only then wipe the camera's card.
3. **Calibrate each camera position once**, using a frame **from the recording itself**
   (a photo or another resolution gives wrong distances):

       cd vision
       python -m pulse_vision.calibrate <recording> --at 60 --out court1.json --court-id <court id>

   Click every court point you can see. The error should be under 0.10 m near and 0.25 m far.
   The court id is on the host's match page. Upload `court1_pulse.json` there.
4. On each match page: save the side each player played, choose the team nearest the camera, press **Make the report**.
5. Start the worker on the PULSE computer (see `vision/README.md`). Players get a notification when it is ready.

If a report stops, the card says why. The usual one is that the score couldn't be matched to the
video: enter the time the first point ended and run it again.

## 6. Telling people

Put this at the court entrance and in the tournament information:

> **This court is being filmed.** PULSE uses the video to make match statistics and clips for players
> who have agreed to it. We do not use face recognition. If you have not agreed, no statistics or clips
> of you are published. Questions, or to have your data deleted: ask the tournament desk.

A player can stop at any time in their profile. Their stats and every clip they are in are deleted from PULSE.

## 7. Keeping and deleting recordings

The website deletes clips and stats by itself. **The files on the PULSE computer are yours to manage:**

- `raw/` holds the full recordings, `work/` holds player positions. Keep the drive encrypted (BitLocker) and out of shared folders.
- Suggested: delete both 30 days after the event, unless all four players agreed to a longer use.
- When a player asks for deletion, also delete `raw/<match id>` and `work/<match id>` for their matches.

The wording, the 30 days and consent for under-18s **must be checked by a lawyer** against India's
data protection law (DPDP) before the first public event. The guardian box in the app is a
statement by the user; it does not verify the guardian.
