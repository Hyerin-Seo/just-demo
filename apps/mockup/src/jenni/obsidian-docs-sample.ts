export const OBSIDIAN_DOCS_HOME_PATH = "Obsidian Docs/Obsidian Developer Docs.md";

export const OBSIDIAN_DOCS_FILES: Array<[string, string]> = [
  [
    OBSIDIAN_DOCS_HOME_PATH,
    `Welcome to the official Obsidian Developer Documentation, where you can learn how to build plugins and themes for [Obsidian](https://obsidian.md). For tips on how to use Obsidian, visit [the official Help site](https://help.obsidian.md).

## Plugins

Build plugins to extend the existing functionality in Obsidian using TypeScript.

- [[Build your first plugin]]
- [[Submit your plugin]]

## Themes

Design beautiful themes and snippets for Obsidian using CSS.

- [[Build your first theme]]
- [[Submit your theme]]
- [[CSS variables]]

## Community directory

Publish and manage your plugins, themes, and organizations in the [[Community directory]].

- [[Set up and claim]]
- [[Developer policies]]
- [[Organizations]]

## Join the developer community

If you get stuck, or if you're looking for feedback, [join the community](https://obsidian.md/community).

- \`#plugin-dev\` and \`#theme-dev\` channels on Discord.
- [Developers & API](https://forum.obsidian.md) and [Share & showcase](https://forum.obsidian.md) on the forum.

## Contributing

If you see any errors or room for improvement on this site, or want to submit a PR, feel free to open an issue on [our GitHub repository](https://github.com/obsidianmd/obsidian-developer-docs).
Additional details are available on our [readme](https://github.com/obsidianmd/obsidian-developer-docs#readme).

Thank you in advance for contributing!
`,
  ],
  [
    "Obsidian Docs/Build your first plugin.md",
    `Plugins let you extend Obsidian with your own features to create a custom note-taking experience.

In this tutorial, you'll compile a sample plugin from source code and load it into Obsidian.

## What you'll learn

After you've completed this tutorial, you'll be able to:

- Configure an environment for developing Obsidian plugins.
- Compile a plugin from source code.
- Reload a plugin after making changes to it.

## Prerequisites

To complete this tutorial, you'll need:

- [Git](https://git-scm.com) installed on your local machine.
- A local development environment for [Node.js](https://nodejs.org).
- A code editor, such as [Visual Studio Code](https://code.visualstudio.com).

## Next steps

- Learn how to [[Optimize plugin load time]].
- Ready to share? Read [[Submit your plugin]] and [[Developer policies]].
- Back to [[Obsidian Developer Docs]].
`,
  ],
  [
    "Obsidian Docs/Submit your plugin.md",
    `Share your plugin with the Obsidian community by submitting it to the [[Community directory]].

## Before you submit

- Review the [[Developer policies]] carefully.
- Verify your manifest and release tags on GitHub.
- Make sure you've followed [[Build your first plugin]] and [[Optimize plugin load time]].

## Submission steps

1. Create a GitHub release matching your \`manifest.json\` version.
2. Open a pull request against \`obsidian-releases\`.
3. Track review feedback under [[Set up and claim]].
`,
  ],
  [
    "Obsidian Docs/Build your first theme.md",
    `Themes customize the look and feel of Obsidian using standard CSS and [[CSS variables]].

## Getting started

Create a \`theme.css\` and \`manifest.json\` inside \`.obsidian/themes/YourTheme/\`.

## Related guides

- Customize colors and spacing with [[CSS variables]].
- When ready, follow [[Submit your theme]] to publish to the [[Community directory]].
`,
  ],
  [
    "Obsidian Docs/Submit your theme.md",
    `Publish your custom Obsidian theme to the [[Community directory]] so users can install it with one click.

## Checklist

- Built on top of official [[CSS variables]] from [[Build your first theme]].
- Verified in both light and dark modes.
- Complies with [[Developer policies]].
`,
  ],
  [
    "Obsidian Docs/CSS variables.md",
    `Obsidian exposes a comprehensive set of CSS custom properties for typography, colors, spacing, and workspace chrome.

## Common tokens

- \`--background-primary\`, \`--background-secondary\`
- \`--text-normal\`, \`--text-muted\`, \`--text-faint\`
- \`--interactive-accent\`, \`--divider-color\`

Used across [[Build your first theme]] and [[Submit your theme]].
`,
  ],
  [
    "Obsidian Docs/Community directory.md",
    `The Community directory lists all approved plugins, themes, and [[Organizations]] in Obsidian.

## Managing listings

- [[Set up and claim]] your developer profile.
- Follow [[Developer policies]] for updates and security.
- Submit work via [[Submit your plugin]] or [[Submit your theme]].
`,
  ],
  [
    "Obsidian Docs/Set up and claim.md",
    `Claim your existing plugins or themes in the [[Community directory]] to manage metadata and team access.

## Requirements

- Verified GitHub account linked to your repository.
- Compliance with [[Developer policies]] and [[Organizations]] guidelines.
`,
  ],
  [
    "Obsidian Docs/Developer policies.md",
    `All community plugins and themes must follow Obsidian's Developer policies to protect user privacy and vault safety.

## Key rules

- No undisclosed telemetry or remote code execution.
- Keep user vault data local unless explicitly configured.
- Applies to all entries in the [[Community directory]] and [[Organizations]].
`,
  ],
  [
    "Obsidian Docs/Organizations.md",
    `Organizations allow teams to co-maintain multiple plugins and themes under one verified namespace in the [[Community directory]].

## Related

- [[Set up and claim]]
- [[Developer policies]]
`,
  ],
  [
    "Obsidian Docs/Optimize plugin load time.md",
    `Fast startup keeps Obsidian feeling instantaneous even with dozens of installed plugins.

## Tips

- Defer heavy work until \`onLayoutReady\`.
- Avoid synchronous disk reads during \`onload()\`.
- See [[Obsidian Developer Docs]] and [[Build your first plugin]] for lifecycle details.
`,
  ],
];
