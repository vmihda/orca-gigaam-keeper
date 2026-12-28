# GigaAM Keeper for Orca

An [Orca](https://github.com/stablyai/orca) plugin that runs [GigaAM-Dev](https://huggingface.co/alesha-pro/GigaAM-Dev-GGUF) as the on-device dictation model. GigaAM-Dev recognizes Russian and English and is fine-tuned on developer vocabulary. It runs inside Orca, with no separate server.

This plugin is unofficial and has no connection to the Orca or GigaAM developers.

> **Warning:** the plugin replaces Whisper Large v3 Turbo. Don't install it if you use that model.

## Install

You need macOS and Orca 1.4.326 or newer in `/Applications/Orca.app`. The plugin has been tested only on Orca 1.4.326 and Apple Silicon.

1. Install the plugin:

   ```sh
   orca plugin install vmihda/orca-gigaam-keeper
   ```

   The plugin runs code on your computer, so Orca lists the access it asks for and prints the command that approves it.

2. Wait for the notification that GigaAM is installed. The first download is 255 MB.
3. In **Settings > Chat & voice**, select **Whisper Large v3 Turbo**. GigaAM runs under that name. Don't click **Download**, which fetches the real Whisper.

## How it works

Orca has no setting for adding your own speech model, but its engine, `transcribe.cpp`, supports GigaAM. Orca recognizes an installed model by its file name and size, so the plugin puts GigaAM-Dev in the Whisper Large v3 Turbo folder and pads it with zeros to the expected size. The app itself is not modified.

The plugin starts with Orca and compares the model's SHA-256 with the expected one. If the model is missing or another file has taken its place, the plugin restores it and shows a notification. It keeps a backup in `~/Library/Application Support/orca-gigaam`, so restoring works offline. After the check the plugin stops its process, so it uses no memory until the next start or click.

Click **GigaAM** in the status bar to check again. It shows **GigaAM: OK** for a few seconds if the model is in place, and stays red with **GigaAM: error** if the check failed.

## Limitations

- GigaAM-Dev supports only Russian and English.
- Orca still shows Whisper's name, languages and error rates for this model.
- If an Orca release renames or resizes the Whisper file, the plugin adapts. If the release drops that model, the plugin reports an error and changes nothing.

## Troubleshooting

`orca plugin list` shows the plugin as `idle` between checks. That is normal.

To see the results of past checks, read the log:

```sh
orca plugin logs vmihda.gigaam-keeper
```

## Uninstall

1. Remove the plugin and its backup:

   ```sh
   orca plugin uninstall vmihda.gigaam-keeper
   rm -r ~/Library/Application\ Support/orca-gigaam
   ```

2. In **Settings > Chat & voice**, delete Whisper Large v3 Turbo.

## Development

```sh
node --test
orca plugin validate .
```

## License

The plugin is under the [MIT license](LICENSE). The model is not part of this repository. The plugin downloads it from Hugging Face, where its author publishes it under MIT.
