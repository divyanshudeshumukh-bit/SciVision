---
name: "SciVision — Scientific Intelligence System"
description: "A precision scientific discovery design system uniting dark-navy analytical dashboards, editorial laboratory paper surfaces, restrained spatial motion, and clear educational hierarchy."
---

## Overview

SciVision is an AI-powered scientific research and learning platform with the tagline **Explore. Visualise. Understand.** Designed for students, curious learners, and independent investigators, the interface blends four complementary visual directions into one disciplined system:

- **Scientific Intelligence (Primary Shell):** Deep charcoal-navy surfaces, restrained cyan and electric-blue accents, crisp 1px structural borders, and tabular data typography.
- **Research Laboratory (Scientific Content):** Editorial serif headlines, structured paper cards, high-contrast light reading surfaces used selectively for scholarly abstracts and citations, and clear publication metadata.
- **Exploration Console (Discovery & Opening):** Subtle orbital and particle-network motifs, deep spatial depth, and calm 2–4 second transitions that respect `prefers-reduced-motion`.
- **Science Learning Platform (Explanations):** Plain-language summaries, progressive disclosure of technical controls, and accessible, labelled charts and diagrams.

## Colors

The palette pairs deep obsidian-black surfaces (`#060911`, `#0B101B`, `#101726`) with electric-blue (`#60A5FA`, `#2563EB`) accents and crisp pure-white (`#FFFFFF`) typography. Selective pure-white Research Laboratory and Learning surfaces (`#FFFFFF`, `#F8FAFC`) provide high-contrast analytical clarity for charts, pathways, and scholarly literature.

- **Primary (Electric Blue):** Drives primary actions, active navigation pills, and primary data series.
- **Secondary (Sky Blue):** Supports secondary actions, comparison series, and orbital highlights.
- **Tertiary (Amber):** Highlights solar, planetary, or thermal anomalies and warning thresholds.
- **Success / Error:** Reserved strictly for dataset verification states, query status, and destructive actions.

```yaml
colors:
  success: "#10B981"
  on-success: "#00291B"
  warning: "#F59E0B"
  on-warning: "#2B1900"
  light:
    primary: "#1D4ED8"
    on-primary: "#FFFFFF"
    primary-container: "#2563EB"
    on-primary-container: "#FFFFFF"
    secondary: "#0284C7"
    on-secondary: "#131313"
    secondary-container: "#0EA5E9"
    on-secondary-container: "#333333"
    tertiary: "#B45309"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#D97706"
    on-tertiary-container: "#2A2A2A"
    error: "#DC2626"
    on-error: "#FFFFFF"
    error-container: "#FEE2E2"
    on-error-container: "#991B1B"
    background: "#F8FAFC"
    on-background: "#090D16"
    surface: "#F8FAFC"
    surface-dim: "#E2E8F0"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F1F5F9"
    surface-container: "#E2E8F0"
    surface-container-high: "#CBD5E1"
    surface-container-highest: "#94A3B8"
    on-surface: "#090D16"
    surface-variant: "#E2E8F0"
    on-surface-variant: "#334155"
    outline: "#64748B"
    outline-variant: "#CBD5E1"
    inverse-surface: "#0B101B"
    inverse-on-surface: "#FFFFFF"
    inverse-primary: "#60A5FA"
  dark:
    primary: "#60A5FA"
    on-primary: "#06152B"
    primary-container: "#2563EB"
    on-primary-container: "#FFFFFF"
    secondary: "#93C5FD"
    on-secondary: "#071E3D"
    secondary-container: "#1D4ED8"
    on-secondary-container: "#FFFFFF"
    tertiary: "#FBBF24"
    on-tertiary: "#2E1A00"
    tertiary-container: "#D97706"
    on-tertiary-container: "#2A2A2A"
    error: "#FCA5A5"
    on-error: "#450A0A"
    error-container: "#7F1D1D"
    on-error-container: "#FEE2E2"
    background: "#060911"
    on-background: "#FFFFFF"
    surface: "#060911"
    surface-dim: "#060911"
    surface-bright: "#1E293B"
    surface-container-lowest: "#04060C"
    surface-container-low: "#0B101B"
    surface-container: "#101726"
    surface-container-high: "#162033"
    surface-container-highest: "#1E293B"
    on-surface: "#FFFFFF"
    surface-variant: "#1E293B"
    on-surface-variant: "#CBD5E1"
    outline: "#64748B"
    outline-variant: "#1E293B"
    inverse-surface: "#FFFFFF"
    inverse-on-surface: "#090D16"
    inverse-primary: "#1D4ED8"
```

## Typography

A three-role typographic hierarchy balances editorial gravitas with technical clarity:
- **Faustina** (`display`, `headline`) brings scholarly authority to hero titles, research questions, and paper titles.
- **Poppins** (`title`, `body`, `label`) delivers crisp geometric legibility for navigation, controls, and plain-language explanations.
- **Source Code Pro** (`mono`) formats numerical measurements, coordinates, dataset IDs, dates, and DOIs with strict alignment (`tabular-nums`).

```yaml
typography:
  display-lg:
    fontFamily: "Faustina"
    fontSize: 44px
    fontWeight: 600
    lineHeight: 52px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Faustina"
    fontSize: 30px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Faustina"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Faustina"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: 0px
  headline-sm:
    fontFamily: "Faustina"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: 0px
  title-lg:
    fontFamily: "Poppins"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: 0px
  title-md:
    fontFamily: "Poppins"
    fontSize: 16px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: 0px
  body-lg:
    fontFamily: "Poppins"
    fontSize: 16px
    fontWeight: 400
    lineHeight: 26px
    letterSpacing: 0px
  body-md:
    fontFamily: "Poppins"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Poppins"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Poppins"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Poppins"
    fontWeight: 500
    fontSize: 12px
    lineHeight: 16px
    letterSpacing: 0.2px
  label-sm:
    fontFamily: "Poppins"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Source Code Pro"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Source Code Pro"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop applications use a **persistent collapsible left sidebar** (`260px` expanded, `72px` collapsed) paired with a fluid main workspace constrained to `1200px` max-width for reading and analytical comfort. Spacing adheres to a strict `4px` / `8px` grid so charts, tables, and editorial cards align cleanly.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 32px
```

## Elevation & Depth

Hierarchy relies on **tonal surface stepping** (`surface` -> `surface-container-low` -> `surface-container` -> `surface-container-high`) and **1px hairline outlines** (`outline-variant`) rather than heavy drop shadows or glowing neon borders. Selective light editorial cards (`light-surface-container-lowest`) create natural contrast separation for scholarly literature without breaking the calm laboratory atmosphere.

## Shapes

Controlled, technical radii keep data panels crisp while giving interactive inputs and pills approachable polish.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Motion is cinematic yet restrained. The opening particle-network sequence completes within 2–4 seconds, includes an immediate **Skip** control, and respects `prefers-reduced-motion: reduce`. In-app transitions animate only `transform`, `opacity`, and `color`—never layout geometry.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 280ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
  opening-sequence:
    duration: 2800ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
```

## Voice & Content Strategy

- **Tone:** Clear, curious, scientifically rigorous, never patronizing or buzzword-heavy.
- **Capitalisation:** Sentence case for headings, buttons, and navigation labels; proper nouns for scientific domains and datasets (e.g., *NASA GISS*, *CRISPR-Cas9*, *ESA Gaia*).
- **Terminology:** Distinguish *Numerical Measurements*, *Scholarly References*, *Scientific Images*, and *Simple-Language Explanations* explicitly—never conflate a paper abstract with a dataset measurement.
- **Data & Units:** Always pair numbers with SI or domain-standard units (`°C`, `mm/yr`, `AU`, `ppm`) and source attribution.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Table** → `@components/table.html` — `table-standard`, `table-interactive`, `table-selectable`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
