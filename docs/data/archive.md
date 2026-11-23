# Raw-data archive in Google Drive

The raw downloads can be copied to Google Drive so that large, fully processed ones need not stay
on the laptop. The archive is a copy, never the working data: training reads local files, and a
dataset is restored and verified against its lock before it is used again.

## One-time setup (done by the account owner)

1. Install rclone from its official release, checking the published SHA-256
   (`b00f00b3266c3764413afe599d3ec316f6f43b3e0ea8a0bc1d186d2133e46df7` for v1.76.0):

   ```bash
   curl -fL -o /tmp/rclone-v1.76.0-linux-amd64.zip https://downloads.rclone.org/v1.76.0/rclone-v1.76.0-linux-amd64.zip
   ```

   ```bash
   sha256sum /tmp/rclone-v1.76.0-linux-amd64.zip
   ```

   ```bash
   unzip -o /tmp/rclone-v1.76.0-linux-amd64.zip -d /tmp && install -m 0755 /tmp/rclone-v1.76.0-linux-amd64/rclone ~/.local/bin/rclone
   ```

2. Connect Google Drive with the narrowest permission, `drive.file`: rclone can then see only the
   files it creates, not anything else in the Drive. A browser window opens; sign in and allow.

   ```bash
   rclone config create gdrive drive scope=drive.file
   ```

## Use

```bash
uv run python -m vigilia.data.archive upload fsd50k tau_urban_2020_mobile   # copy, then check
uv run python -m vigilia.data.archive check fsd50k                         # sizes and MD5s match?
uv run python -m vigilia.data.archive restore fsd50k                       # copy back
uv run python -m vigilia.data.files verify fsd50k                          # against the lock
```

Files go to `VIGILIA-archive/raw/<dataset>/` in the Drive. A dataset is recorded in
`configs/data_archive.json` (with its lock digest) only after `rclone check` finds every file's
size and MD5 identical in the Drive.

## What may be archived

| Data | Archive? | Note |
| --- | --- | --- |
| FSD50K, TAU, YAMNet, OpenStreetMap, weather, SF dispatch | Yes | Private copies are not redistribution under their licences |
| GeoLife, ExtraSensory | Yes, private only | Public research datasets, but they hold location traces of real people: never share the folder |
| Field-pilot data | **No** | The data management plan allows only college-controlled storage |

Deleting a local copy after archiving is a separate decision, taken per dataset.
