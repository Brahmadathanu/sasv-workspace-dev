// Reads the pull_request trigger of a workflow file and applies GitHub's path filter rules.
// Deliberately small: anything it does not understand throws, so the caller fails closed.

export function pullRequestTrigger(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const on = lines.findIndex((l) => /^on:/.test(l));
  if (on < 0) throw new Error("workflow has no block-style 'on:' key");
  if (!/^on:\s*(#.*)?$/.test(lines[on])) throw new Error("inline 'on:' is not supported");
  const block = [];
  for (const line of lines.slice(on + 1)) {
    if (/^[^\s#]/.test(line)) break;
    block.push(line);
  }
  const start = block.findIndex((l) => /^  pull_request:/.test(l));
  if (start < 0) {
    if (block.some((l) => /^\s*-?\s*pull_request\s*(#.*)?$/.test(l))) throw new Error("unsupported pull_request form");
    return null;
  }
  if (!/^  pull_request:\s*(#.*)?$/.test(block[start])) throw new Error("inline pull_request is not supported");
  const trigger = { paths: null, branches: null };
  let key = null;
  for (const line of block.slice(start + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    if (/^ {0,2}\S/.test(line)) break;
    const head = /^    ([a-z-]+):\s*(.*?)\s*$/.exec(line);
    if (head) {
      key = head[1];
      if (key === "types") continue;
      if (key !== "paths" && key !== "branches") throw new Error("unsupported pull_request key: " + key);
      if (head[2] === "") trigger[key] = [];
      else if (/^\[.*\]$/.test(head[2])) trigger[key] = head[2].slice(1, -1).split(",").map(unquote);
      else throw new Error("unsupported value for " + key);
      continue;
    }
    const item = /^ {4,6}- (.+?)\s*$/.exec(line);
    if (item && key) { if (key !== "types") trigger[key].push(unquote(item[1])); continue; }
    throw new Error("unsupported line in pull_request: " + line);
  }
  return trigger;
}

const unquote = (value) => value.trim().replace(/^(['"])(.*)\1$/, "$2");

export function globToRegExp(glob) {
  if (/[?+[\]{}]/.test(glob)) throw new Error("unsupported pattern: " + glob);
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith("**/", i)) { out += "(?:.*/)?"; i += 2; }
    else if (glob.startsWith("**", i)) { out += ".*"; i += 1; }
    else if (glob[i] === "*") out += "[^/]*";
    else out += glob[i].replace(/[.^$|()\\]/g, "\\$&");
  }
  return new RegExp("^" + out + "$");
}

// Later patterns win; a leading "!" excludes.
export function matches(patterns, file) {
  let included = false;
  for (const pattern of patterns) {
    const negated = pattern.startsWith("!");
    if (globToRegExp(negated ? pattern.slice(1) : pattern).test(file)) included = !negated;
  }
  return included;
}

export function applies(trigger, changedFiles, baseBranch) {
  if (!trigger) return false;
  if (trigger.branches && !matches(trigger.branches, baseBranch)) return false;
  return !trigger.paths || changedFiles.some((file) => matches(trigger.paths, file));
}
