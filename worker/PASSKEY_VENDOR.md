# Passkey verifier provenance

The final vendored block in `sailing-map-library.mjs` is a browser-targeted IIFE generated from the following pinned package versions. The production Worker is a single self-contained dashboard script. CI and deployment use the checked-in block.

- @hexagon/base64 1.1.28 (MIT)
- @levischuck/tiny-cbor 0.2.13 (MIT)
- @peculiar/asn1-android 2.11.1 (MIT)
- @peculiar/asn1-asym-key 2.11.1 (MIT)
- @peculiar/asn1-cms 2.11.1 (MIT)
- @peculiar/asn1-csr 2.11.1 (MIT)
- @peculiar/asn1-ecc 2.11.1 (MIT)
- @peculiar/asn1-pfx 2.11.1 (MIT)
- @peculiar/asn1-pkcs8 2.11.1 (MIT)
- @peculiar/asn1-pkcs9 2.11.1 (MIT)
- @peculiar/asn1-rsa 2.11.1 (MIT)
- @peculiar/asn1-schema 2.11.1 (MIT)
- @peculiar/asn1-x509 2.11.1 (MIT)
- @peculiar/asn1-x509-attr 2.11.1 (MIT)
- @peculiar/asn1-x509-post-quantum 2.11.1 (MIT)
- @peculiar/utils 2.0.3 (MIT)
- @peculiar/x509 2.2.0 (MIT)
- @simplewebauthn/server 14.1.0 (MIT)
- asn1js 3.1.0 (BSD-3-Clause)
- pvtsutils 1.3.6 (MIT)
- pvutils 1.2.0 (MIT)
- reflect-metadata 0.2.2 (Apache-2.0)
- tslib 2.9.1 (0BSD)
- tsyringe 4.10.0 (MIT)
- tslib 1.14.1 (0BSD)

License texts are in PASSKEY_THIRD_PARTY_LICENSES.txt. For a deliberate verifier refresh, bundle an entry point exporting generateRegistrationOptions, generateAuthenticationOptions, verifyRegistrationResponse and verifyAuthenticationResponse from @simplewebauthn/server. The v14.1.0 block was generated with esbuild 0.25.12 using `--bundle --format=iife --global-name=GpsWebAuthn --platform=browser --target=es2022 --minify --legal-comments=inline`. Refresh provenance, licenses and the synthetic ceremony test with any update.
