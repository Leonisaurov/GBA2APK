# GameHacking.org as a direct GBA cheat provider (research, not an integration)

## Exact edition references

The site's [GBA directory](https://gamehacking.org/system/gba/p/2) distinguishes
regions; search by series title alone is not an exact match:

| Listing | Catalog size | CRC32 from listing | Serial from listing |
|---|---:|---|---|
| [Pokémon Edición Esmeralda, Spain](https://gamehacking.org/game/5623) | 16M | `8C4D3108` | `AGB-BPES-ESP` |
| [Pokémon Emerald Version, USA/Europe](https://gamehacking.org/game/5630) | 16M | `1F1C08FB` | `AGB-BPEE-USA`, `AGB-BPEP` |
| [Pokémon Version Émeraude, France](https://gamehacking.org/game/5647) | 16M | `A3FDCCB1` | Not shown |
| [Pocket Monsters Emerald, Japan](https://gamehacking.org/game/5611) | 16M | `4881F3F8` | `AGB-BPEJ-JPN` |
| [Pokémon Smaragd-Edition, Germany](https://gamehacking.org/game/5646) | 16M | `34C9DF89` | Not shown |
| [Pokémon Versione Smeraldo, Italy](https://gamehacking.org/game/5657) | 16M | `A0AEC80A` | Not shown |

The directory reported **8** Spanish codes, compared with **177** for the
USA/Europe entry; these counts include codes the Maker runtime may reject.
The Spanish listing shows CodeBreaker-family examples, including master
codes; the USA/Europe listing also labels Action Replay MAX. A cartridge
header serial, a title, or a CRC32 is discovery evidence, not sufficient
to attach a catalog to a different or patched ROM. Prefer a strong verified
SHA-256, exact size and revision match against the *effective local* ROM.
No ROM or game data is sent to the provider.

## Why there is no direct downloader here

- The [provider's own description](https://gamehacking.org/) documents
  format conversion and specific relationships with MiSTer, RetroArch and
  other projects. This does not verify a licensed public API or general
  permission to reproduce their catalog in Maker.
- The site's [published downloads](https://gamehacking.org/download) include
  GBA utilities. No supported GBA JSON/XML/API contract, rate limits, or
  blanket permission for automatic redistribution were verified. A historical
  [forum request for a remote-code API](https://forum.gamehacking.org/forum/misc/under-constuction-to-be-added/215680-api-for-remote-cheat-code-retreval)
  is not documentation or proof of present availability.
- On the current host one ordinary, bounded GET of the Spanish listing returned
  HTTP 403. The public indexed listing confirmed the metadata; no client
  impersonation, CAPTCHA bypass, automation evasion, HTML scraper, ROM or
  database download was attempted. This does not prove the site is down.
- GameHacking's [history of obtaining individual contributors' permission](https://wiki.gamehacking.org/History_of_GSHI)
  does not establish permission for third parties to reuse and ship all
  entries. Retain original author/source if a supported permission path emerges.
- Maker already links these exact pages from its own curated edition selector.
  Preserve that manual route and the local exact-edition catalog importer;
  do not add another label implying the same data is a fresh provider, or
  silently switch from Spanish to English.

## Guardrails for a future approved integration

Use first-party documented machine-facing export only after confirming
permission, supported GBA formats, and rate limits. Pin the expected
HTTPS origin, bound input, attach visible edition and source, and keep entries
disabled pending selection. Never infer a format from digits alone:
GameShark generations, CodeBreaker and Action Replay raw/encrypted
implementations are not interchangeable. Master/enable codes, incomplete
condition chains, ROM patches, pointer writes and writes outside permitted
WRAM are not compatible just because a listing calls them a cheat. Maker
must still validate operations before presenting them as usable and must
not run cheats with Link enabled. No listed codes were reproduced, used,
or tested on a commercial ROM for this study.
