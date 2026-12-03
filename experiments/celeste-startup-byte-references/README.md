# Celeste Classic v1.2: first two typed startup byte references

At GBA2APK `85a23044fade2e83975354e0d5278339d97518ab`, the
[author's v1.2 release](https://github.com/JeffRuLz/Celeste-Classic-GBA/releases/tag/v1.2)
(SHA-256 `4463620519f9c60a435ef0a6fa2cca123409380881fb0d00c63f2daed0c4f85b`)
was emitted with cap 5000, empty profile, `--typed-crt --no-cartridge`.
The audit identifies legacy GNU startup copying a 2196-byte .data
section from 0x0852a51c to 0x030030ec. The detached execution stops
before F1 on the first read of that section.

| RAM lane | Emitted evidence (Thumb block address, even) | Tagged source |
| --- | --- | --- |
| +0 | JavaBlock4.f47 at 0x080021f8 reads .data+0 as a byte and passes it in R0 to 0x08000fac before the sprite/hair calls. | [Initialized `max_djump=1`](https://github.com/JeffRuLz/Celeste-Classic-GBA/blob/v1.2/src/main.c#L305-L313); [`player_spawn_draw` passes it to `set_hair_color`](https://github.com/JeffRuLz/Celeste-Classic-GBA/blob/v1.2/src/main.c#L1136-L1140). |
| +1 | JavaBlock12.f26/f27 at 0x080055fa/0x08005606 decrement a counter, clear the camera, then test .data+1. The taken path tests the counter and calls the same function twice with 5, then applies camera offsets. | [Initialized `can_shake=true`](https://github.com/JeffRuLz/Celeste-Classic-GBA/blob/v1.2/src/main.c#L281-L286); [the corresponding shake/camera control](https://github.com/JeffRuLz/Celeste-Classic-GBA/blob/v1.2/src/main.c#L2137-L2143). |

The source and emitted operations corroborate the field identities and
the declared initializers **semantically**. They do not verify initializer
bytes in the linked binary; these are direct reader examples, not a
claim about dynamic first use. Nothing here determines lanes +2/+3.
A later setter cannot justify synthesizing the initial word, and a
recognized two-byte prefix is not a complete 32-bit initializer.

The optional check takes the unchanged **local** tagged main.c and
existing generated source directory. It only checks textual signatures,
does not fetch or compile, and cannot certify the matched binary:

```sh
python3 check-signatures.py /local/author-v1.2/src/main.c /local/existing/java-dir
```
