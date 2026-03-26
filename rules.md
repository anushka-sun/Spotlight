# Spotlight — Design Rules & Quality Standards

## Core Principles

### 1. Simplicity First
The plugin does one thing and does it well. Every interaction should feel obvious. If a user has to think about how to use it, something is wrong. No feature bloat — earn the right to add complexity by nailing the basics.

### 2. Non-Destructive Always
The plugin must never modify, move, or delete the user's original objects. We only create new layers. The user's work is sacred.

### 3. Instant Feedback
Every action produces visible feedback within 100ms. The user should never wonder "did it work?" — they see the spotlight appear, or they see a clear error message.

### 4. Craft in the Details
The difference between good and great is in the details most people don't consciously notice: the exact border-radius on a button, the weight of a status message, the easing on a hover state. Sweat these details.

## UI Standards

### Layout
- **Panel size**: 280 x 200px — small enough to not obstruct the canvas
- **Padding**: 16px on all sides
- **Spacing**: 16px between sections, 6px between label and control
- **Alignment**: Left-aligned labels, full-width controls and buttons

### Typography
- **Font**: Inter (Figma's system font) with system fallbacks
- **Sizes**: 13px for headings, 12px for buttons, 11px for labels and status
- **Weights**: 600 for headings and buttons, 500 for labels, 400 for status
- **Color hierarchy**: #1e1e1e (primary), #666 (secondary), #999 (tertiary)

### Interactive Elements
- **Buttons**: 36px height, 8px border-radius, full-width
- **Primary button**: #1e1e1e background, white text — high contrast, confident
- **Hover**: Lighten to #333
- **Active**: Scale to 0.98 — subtle physical feedback
- **Disabled**: #ccc background, no pointer cursor
- **Transitions**: 150ms ease for color, 100ms ease for transform

### Status Messages
- **Default** (#999): Instructional — "Select an object, then click Create Spotlight"
- **Success** (#2e7d32): Confirmation — "Spotlight created!"
- **Error** (#e53935): Problem — clear description of what went wrong and what to do
- Status messages are 11px, centered, and never more than one line

### Slider
- **Track**: 4px height, #e5e5e5, 2px border-radius
- **Thumb**: 14px circle, #333 fill, white 2px border, subtle shadow
- **Value display**: Tabular numerals, right-aligned, #999

## Plugin Behavior Standards

### Selection Handling
- Exactly one object must be selected — provide clear guidance for zero or multiple selections
- The selected object must be inside a frame — explain if it's not
- Never silently fail

### Spotlight Creation
- Overlay covers the entire outermost frame, not just the immediate parent
- Cutout matches the visual shape of the object, including rotation and complex paths
- Spotlight layer is always named "Spotlight Effect" for easy identification
- Spotlight layer is placed at the top of the frame's layer stack
- After creation, the spotlight layer is selected so the user can immediately adjust it

### Error Messages
Write error messages that are:
- **Specific**: "Select an object inside a frame first" not "Invalid selection"
- **Actionable**: Tell the user what to do, not just what went wrong
- **Brief**: One sentence, no technical jargon

## Definition of Done

A change is complete when:
1. TypeScript compiles with zero errors (`npm run build`)
2. The plugin loads in Figma without console errors
3. Core flow works: select object → Create Spotlight → overlay with cutout appears
4. Tested with at least 3 node types (rectangle, text, component instance)
5. Original objects are untouched after plugin runs
6. Error states show correct messages
7. UI matches the standards above — check spacing, colors, typography
