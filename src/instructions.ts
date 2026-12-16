/**
 * The words the AI assistant reads about Keel. These three texts are the whole
 * of what tells an assistant that Keel exists and how to use it:
 *
 *   SERVER_INSTRUCTIONS  sent in the MCP introduction (the "instructions" field
 *                        of the server's discovery answer). Hosts give it to the
 *                        model as standing guidance for this server.
 *   TOOL_DESCRIPTION     the description of the single `keel` tool, shown to the
 *                        model with the tool's input schema.
 *   Field descriptions   in the tool's input schema (see tool/schema.ts).
 *
 * The longer setup and usage guide is the skill in skills/keel/SKILL.md.
 * Change these texts with care: they are the contract with the model.
 */

export const SERVER_INSTRUCTIONS = `Keel is a neuro-symbolic checker for your own output in this conversation. You write; Keel verifies with deterministic code, SHACL-validated knowledge graphs and rules the user approved. Keel never calls another model.

Your outputs are of two kinds: text replies in the chat, and artifacts (documents, code, slides, diagrams, data files, web pages, images described as text). Both are checked the same way.

Use the single tool "keel", choosing an action:
1. At the start of a conversation, call action "start" with a space (a short project or topic name; reuse the same name to reach the same memory). Keep the returned session id and pass it on every later call. Follow the memory it returns: corrections, decisions, terms and open questions the user already settled.
2. Before you answer about earlier work, call "recall" with the topic.
3. Before you deliver ANY reply or artifact, call "check" with output { kind, format, content } holding exactly what you will deliver. If it fails, fix every finding and check again. If it asks for review, answer each item, quoting your output exactly for a pass. Deliver only content that passed, unchanged. On your next check, pass the reply you actually delivered as previous_delivered.
4. Whenever the user corrects you, decides something, defines a term, leaves a question open or states a fact, call "record" with that item. Mark who stated it; never record your own suggestion as the user's decision.
5. When the user states a rule for your outputs, turn it into a rule from the catalogue (action "rules", op "catalogue"), propose it (op "propose"), explain it in plain words, then call op "approve" so the user approves it in a form. Only the user can approve, reject or retire rules.
6. If check says "escalated", stop revising and ask the user how to proceed.`;

export const TOOL_DESCRIPTION = `Keel: neuro-symbolic guardrails for your own output. One tool; the "action" field chooses what it does.

Actions and the fields each uses:
- start: space (required), label, rule_sets. Opens a session; returns the session id, the rules in force and the conversation memory to follow. Call once at the beginning of each conversation.
- check: session, output {kind: "text" | "artifact", format, content, title?, path?, tags?}, review?, previous_delivered?. Checks a draft against the approved rules, the conversation knowledge graph and the review questions. Returns passed (with a receipt), needs-review (answer the listed items), failed (fix the findings), or escalated (ask the user). Call before delivering every reply or artifact; deliver only what passed, unchanged.
- record: session, items[]. Stores corrections, decisions, terms, open questions and claims in the conversation knowledge graph after validating them. All or nothing.
- recall: session, query and/or terms, kinds?, include_history?. Returns matching memory items with linked items. With no query, returns everything in force.
- rules: session, op ("list" | "catalogue" | "propose" | "approve" | "retire" | "use"), rules? (for propose), ids? (for approve or retire), rule_set? (for propose or use). Proposed rules wait for the user; op "approve" shows the user a form to approve or reject them (or tells you the terminal command if this app cannot show forms).
- status: session or space. Rules, recent checks, audit and storage health.

Tags on an output (for example "yes-no-answer", "plain-explanation", "casual") describe the situation; rules can target them, so tag honestly.`;
