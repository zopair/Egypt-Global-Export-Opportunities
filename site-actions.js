// Registers this website's read-only operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// The data comes from the same JSON files the page itself loads:
// data/demo-opportunities.json, data/verified-opportunities.json, data/agreements.json.

/**
 * Describes the site's data as read actions the agents can call.
 *
 * Every action only reads. Nothing on the page changes.
 */
class SiteActions {
  /**
   * Fetched files, kept so each file loads once.
   */
  static cache = new Map();

  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   * :return: A promise that resolves when the actions are registered.
   */
  static async registerActions(actions) {
    const demo = await SiteActions.load("data/demo-opportunities.json");
    actions.register(SiteActions.searchAction(demo.opportunities));
    actions.register(SiteActions.filtersAction());
    actions.register(SiteActions.agreementsAction());
    actions.register(SiteActions.statusAction());
  }

  /**
   * Fetch a JSON file from beside this module, once.
   *
   * :param path: The file path relative to this module.
   * :return: A promise for the parsed JSON.
   * :raises Error: When the file cannot be loaded.
   */
  static load(path) {
    if (!SiteActions.cache.has(path)) {
      SiteActions.cache.set(path, SiteActions.fetchJson(path));
    }
    return SiteActions.cache.get(path);
  }

  /**
   * Fetch and parse one JSON file.
   *
   * :param path: The file path relative to this module.
   * :return: The parsed JSON.
   * :raises Error: When the request fails.
   */
  static async fetchJson(path) {
    const response = await fetch(new URL(`./${path}`, import.meta.url), { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`${path} is unavailable: HTTP ${response.status}.`);
    }
    return response.json();
  }

  /**
   * Test hook: use data already in memory, for tests under Node.
   *
   * :param path: The file path the action would fetch.
   * :param data: The parsed JSON to use.
   */
  static useData(path, data) {
    SiteActions.cache.set(path, Promise.resolve(data));
  }

  /**
   * Describe the search action.
   *
   * :param opportunities: The opportunity records, used to limit the id and filter values.
   * :return: The action definition.
   */
  static searchAction(opportunities) {
    const unique = (key) => [...new Set(opportunities.map((o) => o[key]))];
    return {
      name: "search_opportunities",
      description: "Search the demo export opportunities on this page. Every record is simulated sample data, not a real buyer. Filter by continent, sector or Egyptian industrial zone (use values from website_list_filters), by agreement code, or by a word in the country or product (Arabic or English). Returns the matching records with their agreement code and a count. Call it before answering about opportunities.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          continent: { type: "string", enum: unique("continent_ar"), description: "Continent in Arabic, from website_list_filters." },
          sector: { type: "string", enum: unique("sector_ar"), description: "Sector in Arabic, from website_list_filters." },
          zone: { type: "string", enum: unique("zone"), description: "Egyptian industrial zone in Arabic, from website_list_filters." },
          agreement: { type: "string", enum: unique("agreement"), description: "Agreement code, such as EU_AA or NONE." },
          text: { type: "string", maxLength: 80, description: "A word to find in the country or product, in Arabic or English." },
        },
      },
      execute: SiteActions.search,
    };
  }

  /**
   * Return the opportunities that match every filter given.
   *
   * :param args: The validated filters.
   * :return: The count and the matching records, with the demo flag.
   */
  static async search(args) {
    const demo = await SiteActions.load("data/demo-opportunities.json");
    const needle = (args.text || "").trim().toLowerCase();
    const matches = demo.opportunities.filter((o) => {
      if (args.continent && o.continent_ar !== args.continent) {
        return false;
      }
      if (args.sector && o.sector_ar !== args.sector) {
        return false;
      }
      if (args.zone && o.zone !== args.zone) {
        return false;
      }
      if (args.agreement && o.agreement !== args.agreement) {
        return false;
      }
      if (needle) {
        const haystack = [o.country_ar, o.country_en, o.product_ar, o.product_en, o.sector_en].join(" ").toLowerCase();
        return haystack.includes(needle);
      }
      return true;
    });
    return {
      is_demo: demo.meta.is_demo,
      label_en: demo.meta.label_en,
      count: matches.length,
      opportunities: matches,
    };
  }

  /**
   * Describe the action that lists the filter values.
   *
   * :return: The action definition.
   */
  static filtersAction() {
    return {
      name: "list_filters",
      description: "List the continents, sectors, Egyptian industrial zones and agreement codes that the opportunities use, with how many records each has. Call it first when the visitor asks what is available.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: SiteActions.listFilters,
    };
  }

  /**
   * Count the records for each filter value.
   *
   * :return: The values by field, each with its record count.
   */
  static async listFilters() {
    const demo = await SiteActions.load("data/demo-opportunities.json");
    const count = (key) => {
      const out = {};
      for (const o of demo.opportunities) {
        out[o[key]] = (out[o[key]] || 0) + 1;
      }
      return out;
    };
    return {
      total: demo.opportunities.length,
      continents: count("continent_ar"),
      sectors: count("sector_ar"),
      zones: count("zone"),
      agreements: count("agreement"),
    };
  }

  /**
   * Describe the trade-agreement action.
   *
   * :return: The action definition.
   */
  static agreementsAction() {
    return {
      name: "get_agreements",
      description: "Read the trade-agreement and rules-of-origin frameworks on this page: name, scope and condition. Pass a code, or none for all. These are indicative notes, not legal advice.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          code: { type: "string", enum: ["EU_AA", "QIZ", "GAFTA", "MERCOSUR", "COMESA", "AFCFTA", "NONE"], description: "One agreement code. Leave out for all." },
        },
      },
      execute: SiteActions.getAgreements,
    };
  }

  /**
   * Return one agreement or all of them.
   *
   * :param args: The validated arguments, with an optional code.
   * :return: The agreement records and the note.
   */
  static async getAgreements(args) {
    const data = await SiteActions.load("data/agreements.json");
    const codes = args.code ? [args.code] : data.order;
    return {
      note: data.meta.note_en,
      agreements: codes.map((code) => ({ code, ...data.agreements[code] })),
    };
  }

  /**
   * Describe the data-status action.
   *
   * :return: The action definition.
   */
  static statusAction() {
    return {
      name: "get_data_status",
      description: "Say whether the data is simulated or verified: the demo label and date, and how many verified records exist. Call it when the visitor asks whether an opportunity is real.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: SiteActions.getStatus,
    };
  }

  /**
   * Read both data files' status fields.
   *
   * :return: The demo and verified status.
   */
  static async getStatus() {
    const demo = await SiteActions.load("data/demo-opportunities.json");
    const verified = await SiteActions.load("data/verified-opportunities.json");
    return {
      demo: { is_demo: demo.meta.is_demo, label_en: demo.meta.label_en, disclaimer_en: demo.meta.disclaimer_en, updated: demo.meta.updated, records: demo.opportunities.length },
      verified: { records: verified.opportunities.length, status_en: verified.meta.status_en },
    };
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
export { SiteActions };
