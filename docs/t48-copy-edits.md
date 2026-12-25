# T-48 copy edits: before and after

Targets come from DESIGN.md, "Copy lengths". Facts (names, dates, places, numbers, tools, issuers) are kept; only wording changes. Signed off by the owner and applied on 2026-12-21. `tests/unit/migrate-v1.test.ts` reads the field list below: only these fields may differ from the v1 migration.

## 1. `profile.intro.eyebrow` (max 60)

- **Before** (56): // computer engineering undergraduate · mapúa university
- **After** (52): Computer engineering undergraduate, Mapúa University

## 2. `profile.intro.subtitle` (max 140)

- **Before** (147): AI & Computer Vision · Full-Stack Web · FPGA & Embedded Hardware — crafting practical digital and physical solutions remotely from the Philippines.
- **After** (127): AI and computer vision, full-stack web, and FPGA and embedded hardware. Practical systems, built remotely from the Philippines.

## 3. `about.paragraphs.0` (max 300)

- **Before** (408): I'm a Computer Engineering undergraduate at Mapúa University (UOx — fully online) focused on AI & workflow automation, full-stack web development, and embedded hardware systems. With three years of prior coursework in Architecture, I approach engineering with strong spatial and systems thinking—from designing living spaces and diagnosing electronics to building dependable software for everyday operations.
- **After** (279): I study Computer Engineering at Mapúa University (UOx, fully online) and work across AI and workflow automation, full-stack web, and embedded hardware. Three years of Architecture coursework taught me to think in spaces and systems, from living spaces to electronics to software.

## 4. `about.paragraphs.1` (max 300)

- **Before** (322): Completing my degree remotely has shaped a disciplined, self-directed work-from-home workflow. Whether training quantized computer vision models for edge hardware, shipping serverless full-stack web platforms, or automating multi-channel operational workflows, I build accessible technology grounded in real-world utility.
- **After** (241): Studying remotely built a disciplined, self-directed way of working from home. I train quantized vision models for edge hardware, ship serverless web platforms and automate multi-channel workflows. What I build has to be useful in real life.

## 5. `projects.the-forts-resort.summary` (max 160)

- **Before** (218): Production serverless resort booking and facility operations platform for a private resort in Bustos, Bulacan—featuring real-time date availability, QR gate passes, AI guest support, and automated transactional emails.
- **After** (154): Takes bookings and runs operations for a private resort in Bustos, Bulacan: live date availability, QR gate passes, AI guest support and automatic emails.

## 6. `projects.the-forts-resort.headline` (max 70)

- **Before** (76): The Forts Riverside: Serverless Booking, Guest Tracker & Operations Platform
- **After** (69): The Forts Riverside: serverless booking, guest tracker and operations

## 7. `projects.tindahan-pos.summary` (max 160)

- **Before** (183): An offline-first Progressive Web App automating pack-to-piece (tingi) conversions, FIFO/FEFO price protection, and proportional credit (utang) tracking for Philippine micro-retailers.
- **After** (137): Offline-first PWA that handles pack-to-piece (tingi) sales, FIFO/FEFO price protection and utang tracking for Philippine micro-retailers.

## 8. `projects.tindahan-pos.headline` (max 70)

- **Before** (75): Tindahan POS: A Cloud-Synced Retail Engine Built for Local Sari-Sari Stores
- **After** (63): Tindahan POS: a cloud-synced retail engine for sari-sari stores

## 9. `projects.edge-defect-detection.headline` (max 70)

- **Before** (71): From Heavy to Featherweight: Building an Edge-Optimized Defect Detector
- **After** (62): From heavy to featherweight: an edge-optimized defect detector

## 10. `projects.meeting-note-taker.summary` (max 160)

- **Before** (190): An always-on-top Python desktop utility that captures internal WASAPI loopback audio and periodic screen OCR simultaneously, structuring raw transcripts into study guides via the Gemini API.
- **After** (154): Turns lectures and meetings into study guides: captures WASAPI loopback audio and periodic screen OCR, then structures the transcript with the Gemini API.

## 11. `projects.hexadecimal-decoder.summary` (max 160)

- **Before** (203): Custom 4-bit binary-to-hexadecimal (0–F) 7-segment decoder synthesized from Karnaugh-map SOP equations and built across three breadboards with cascaded 7400-series TTL gates and strict Manhattan routing.
- **After** (155): A 4-bit binary-to-hex (0–F) 7-segment decoder from Karnaugh-map SOP equations, built on three breadboards with 7400-series TTL gates and Manhattan routing.

## 12. `projects.hexadecimal-decoder.headline` (max 70)

- **Before** (71): The No-Spaghetti Breadboard: Custom 7400-Series TTL Hexadecimal Decoder
- **After** (65): The no-spaghetti breadboard: a custom 7400-series TTL hex decoder

## 13. `projects.fpga-alu.summary` (max 160)

- **Before** (198): Designed, synthesized, and hardware-verified combinational and sequential digital logic circuits—including multiplexers, decoders, counters, and a 4-bit Arithmetic Logic Unit—on a Tang Nano 9K FPGA.
- **After** (123): Multiplexers, decoders, counters and a 4-bit ALU, designed, synthesized and verified on real hardware: a Tang Nano 9K FPGA.

## 14. `projects.foodlink.summary` (max 160)

- **Before** (174): Full-stack donation coordination platform connecting surplus food donors with community beneficiaries in the Philippines to reduce food waste and support local food security.
- **After** (128): Connects surplus food donors with community beneficiaries in the Philippines, to cut food waste and support local food security.

## 15. `experience.csr-2024.bullets.0` (max 140)

- **Before** (151): Managed high-volume customer inquiries across phone, live chat, and email channels while maintaining clarity, professionalism, and fast response times.
- **After** (112): Handled high-volume customer inquiries by phone, live chat and email, with clear, professional and fast replies.

## 16. `experience.csr-2024.bullets.2` (max 140)

- **Before** (147): Logged, categorized, and tracked client feedback in internal systems, collaborating with cross-functional teams to resolve operational bottlenecks.
- **After** (130): Logged, categorized and tracked client feedback in internal systems, and worked with other teams to clear operational bottlenecks.

## Not changed

- `intro.headline` "Building Intelligent Systems" (28) fits. PRODUCT.md leads with dependable remote help, so a headline such as "Dependable remote engineering" is an option, but it changes the positioning, so it is the owner's call.
- Project titles stay as they are (names). Several headlines repeat their titles; trimming that is a later pass.
- Summaries and headlines already within length: edge-defect-detection summary, fsl-recognition, residential-renovation, electronics-repair, meeting-note-taker headline, fpga-alu headline, foodlink headline.
- `skills` has no subtitle field in the content, so the ≤60 target has nothing to apply to.
