import { useState } from "react";
import { Link } from "react-router-dom";

const snippets = {
  CLI: `shotnode init launch --width 1080 --height 1920\nshotnode check launch\nshotnode preview launch --at 1.0\nshotnode render launch --quality good`,
  Codex: `[mcp_servers.shotnode]\ncommand = "shotnode"\nargs = ["mcp"]`,
  Claude: `{\n  "mcpServers": {\n    "shotnode": {\n      "command": "shotnode",\n      "args": ["mcp"]\n    }\n  }\n}`,
};

export default function StudioPage() {
  const [tab, setTab] = useState<keyof typeof snippets>("CLI");
  return <div className="studio-page container">
    <div className="studio-hero">
      <span className="eyebrow">SHOTNODE STUDIO / FOR BUILDERS</span>
      <h1>From an idea to <em>motion.</em><br />With your agent.</h1>
      <p>Build editable video projects with the command line or connect ShotNode to your AI assistant. Check your work, preview frames, and render locally.</p>
      <div className="studio-actions"><a className="button button-dark" href="https://github.com/naveen6768/shotnode_studio">Explore on GitHub</a><a className="button button-outline" href="#studio-setup">Get started</a></div>
    </div>
    <section className="studio-workflow" aria-label="Studio workflow">
      <div><span>01 / CREATE</span><h2>Describe the idea.</h2><p>Start a project and bring in your own footage, audio and text.</p></div>
      <div><span>02 / REFINE</span><h2>Make it yours.</h2><p>Use the CLI or an MCP-connected agent to shape an editable timeline.</p></div>
      <div><span>03 / RENDER</span><h2>See it move.</h2><p>Check the project, inspect preview frames and render an MP4 on your machine.</p></div>
    </section>
    <section className="studio-console" id="studio-setup">
      <div><span className="eyebrow">YOUR TOOLS, YOUR WORKFLOW</span><h2>Made for the way<br />you <em>build.</em></h2><p>Install the CLI from npm. Node.js 22+, Python 3, and FFmpeg with ffprobe are required. Text rendering also requires the one-time setup below.</p><pre><code>{`npm install -g shotnode-studio@0.1.2\nbash "$(npm root -g)/shotnode-studio/tools/setup_text_tool.sh"\nshotnode doctor`}</code></pre></div>
      <div className="studio-terminal"><div className="studio-tabs" aria-label="Examples">{(Object.keys(snippets) as Array<keyof typeof snippets>).map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => setTab(name)}>{name}</button>)}</div><pre><code>{snippets[tab]}</code></pre><p>{tab === "CLI" ? "Example workflow. Add media and edit the project before rendering." : tab === "Codex" ? "Add to your Codex configuration and restart your client." : "Add to your Claude Desktop MCP configuration and restart the app."}</p></div>
    </section>
    <section className="studio-end"><h2>Build with <em>ShotNode.</em></h2><p>Projects and renders stay on your machine. Explore the setup guides, project format, and MCP tools.</p><a className="button button-dark" href="https://github.com/naveen6768/shotnode_studio/blob/main/docs/MCP_CLIENTS.md">Read the setup guide</a> <Link className="button button-outline" to="/">Explore the Android app</Link></section>
  </div>;
}
