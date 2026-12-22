export type LicenseCategory =
  | "permissive"
  | "weak_copyleft"
  | "copyleft"
  | "source_available"
  | "unknown";

export interface ReferencedLicenseInput {
  path: string;
  text?: string | null;
  status?: "fetched" | "not_found" | "error";
}

export interface LicenseAuditResult {
  spdxId: string | null;
  detectedIds: string[];
  category: LicenseCategory;
  commercialFriendly: boolean;
  score: number;
  verdict: string;
  summary: string;
  obligations: string[];
  warnings: string[];
  dualOrComponentScoped: boolean;
}

interface LicenseProfile {
  canonicalId: string;
  name: string;
  category: LicenseCategory;
  verdictSuffix: string;
  summary: string;
  obligations: string[];
  warnings: string[];
}

const CATEGORY_SCORE: Record<LicenseCategory, number> = {
  permissive: 20,
  weak_copyleft: 15,
  copyleft: 11,
  source_available: 6,
  unknown: 6,
};

// Lower rank = more favorable when electing one option in an OR expression.
const OR_PREFERENCE_RANK: Record<LicenseCategory, number> = {
  permissive: 0,
  weak_copyleft: 1,
  copyleft: 2,
  source_available: 3,
  unknown: 4,
};

// Higher rank = more restrictive when ALL components apply in an AND expression.
const AND_STRICTNESS_RANK: Record<LicenseCategory, number> = {
  permissive: 0,
  weak_copyleft: 1,
  unknown: 2,
  copyleft: 3,
  source_available: 4,
};

const PERMISSIVE_OBLIGATION_NOTICE =
  "Retain original copyright notices and license text in copies or substantial portions.";

const LICENSE_CATALOG: Record<string, LicenseProfile> = {
  MIT: {
    canonicalId: "MIT",
    name: "MIT License",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved open-source license allowing commercial use, modification, and proprietary distribution with minimal notice requirements.",
    obligations: [
      "Include the original copyright notice and MIT permission notice in all copies or substantial portions.",
    ],
    warnings: [],
  },
  "MIT-0": {
    canonicalId: "MIT-0",
    name: "MIT No Attribution",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Ultra-permissive OSI-approved license allowing commercial use, modification, and proprietary distribution without attribution requirements.",
    obligations: ["No attribution or notice retention required."],
    warnings: [],
  },
  "Apache-2.0": {
    canonicalId: "Apache-2.0",
    name: "Apache License 2.0",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved license with an explicit patent grant; allows commercial use, modification, and closed-source distribution.",
    obligations: [
      "Preserve copyright, patent, trademark, and attribution notices (including the NOTICE file if present).",
      "State significant changes made to Apache-2.0 licensed files.",
    ],
    warnings: [],
  },
  "BSD-2-Clause": {
    canonicalId: "BSD-2-Clause",
    name: "BSD 2-Clause License",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved license allowing commercial use, modification, and proprietary distribution.",
    obligations: [
      "Retain copyright notice, list of conditions, and disclaimer in source and binary distributions.",
    ],
    warnings: [],
  },
  "BSD-3-Clause": {
    canonicalId: "BSD-3-Clause",
    name: "BSD 3-Clause License",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved license allowing commercial use and proprietary distribution, with a non-endorsement clause.",
    obligations: [
      "Retain copyright notice, list of conditions, and disclaimer in source and binary distributions.",
      "Do not use the copyright holder's or contributors' names to endorse derived products without permission.",
    ],
    warnings: [],
  },
  ISC: {
    canonicalId: "ISC",
    name: "ISC License",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Functionally equivalent to MIT/BSD-2-Clause; permissive OSI-approved license suited for commercial and proprietary use.",
    obligations: [
      "Include the original copyright notice and ISC permission notice in all copies.",
    ],
    warnings: [],
  },
  Unlicense: {
    canonicalId: "Unlicense",
    name: "The Unlicense",
    category: "permissive",
    verdictSuffix: "Public Domain Dedication (Commercial-Friendly)",
    summary:
      "Public domain dedication allowing unrestricted commercial use, modification, and proprietary distribution.",
    obligations: [
      "No attribution required; note that public-domain dedications carry no explicit patent grant.",
    ],
    warnings: [],
  },
  "0BSD": {
    canonicalId: "0BSD",
    name: "BSD Zero Clause License",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Public-domain-equivalent permissive OSI-approved license requiring no notice preservation for commercial or proprietary use.",
    obligations: ["No attribution or notice retention required."],
    warnings: [],
  },
  "CC0-1.0": {
    canonicalId: "CC0-1.0",
    name: "Creative Commons Zero v1.0 Universal",
    category: "permissive",
    verdictSuffix: "Public Domain Dedication (Commercial-Friendly)",
    summary:
      "Public domain waiver permitting commercial use, modification, and distribution without attribution.",
    obligations: [
      "No attribution required; note that CC0 explicitly excludes patent rights from the waiver.",
    ],
    warnings: [],
  },
  Zlib: {
    canonicalId: "Zlib",
    name: "zlib License",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved license permitting commercial use and proprietary binary distribution.",
    obligations: [
      "Do not misrepresent the origin of the software; mark altered source versions clearly and keep source notices intact.",
    ],
    warnings: [],
  },
  PostgreSQL: {
    canonicalId: "PostgreSQL",
    name: "PostgreSQL License",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved license similar to MIT/BSD allowing commercial and proprietary use.",
    obligations: [PERMISSIVE_OBLIGATION_NOTICE],
    warnings: [],
  },
  "BSL-1.0": {
    canonicalId: "BSL-1.0",
    name: "Boost Software License 1.0",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved license (distinct from Business Source License 1.1) allowing commercial and proprietary use.",
    obligations: [
      "Retain copyright and Boost Software License notices in source distributions (not required for machine-executable object code).",
    ],
    warnings: [],
  },
  "Python-2.0": {
    canonicalId: "Python-2.0",
    name: "Python Software Foundation License 2.0",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved license allowing commercial use, modification, and proprietary distribution.",
    obligations: [
      "Preserve copyright notice and brief summary of changes made to Python-2.0 covered code.",
    ],
    warnings: [],
  },
  "BlueOak-1.0.0": {
    canonicalId: "BlueOak-1.0.0",
    name: "Blue Oak Model License 1.0.0",
    category: "permissive",
    verdictSuffix: "Permissive License (Commercial-Friendly)",
    summary:
      "Modern permissive license with explicit patent grant allowing commercial and proprietary distribution.",
    obligations: [PERMISSIVE_OBLIGATION_NOTICE],
    warnings: [],
  },
  NCSA: {
    canonicalId: "NCSA",
    name: "University of Illinois/NCSA Open Source License",
    category: "permissive",
    verdictSuffix: "Permissive Open Source (Commercial-Friendly)",
    summary:
      "Permissive OSI-approved license combining MIT and BSD-3-Clause terms for commercial and proprietary use.",
    obligations: [
      "Retain copyright notice, conditions, and disclaimer in source and binary distributions.",
    ],
    warnings: [],
  },
  WTFPL: {
    canonicalId: "WTFPL",
    name: "Do What The F*ck You Want To Public License",
    category: "permissive",
    verdictSuffix: "Permissive License (Commercial-Friendly)",
    summary:
      "Ultra-permissive license allowing commercial use and proprietary distribution without attribution obligations.",
    obligations: [
      "No attribution required; note the lack of an explicit warranty disclaimer or patent grant.",
    ],
    warnings: [],
  },
  "MPL-2.0": {
    canonicalId: "MPL-2.0",
    name: "Mozilla Public License 2.0",
    category: "weak_copyleft",
    verdictSuffix: "Weak Copyleft (File-Level Disclosure)",
    summary:
      "File-level weak copyleft OSI license. Commercial use and linking with proprietary code are generally permitted, but modifications to MPL-covered files must be shared under MPL-2.0.",
    obligations: [
      "Make source code available under MPL-2.0 for any modifications to existing MPL-covered files.",
      "Preserve copyright notices and inform recipients how to obtain source code for MPL-covered files.",
    ],
    warnings: [
      "Weak copyleft (MPL-2.0): modifications to covered files trigger file-level source disclosure obligations.",
    ],
  },
  "LGPL-2.1": {
    canonicalId: "LGPL-2.1",
    name: "GNU Lesser General Public License v2.1",
    category: "weak_copyleft",
    verdictSuffix: "Weak Copyleft (Library-Level)",
    summary:
      "Library-level weak copyleft OSI license. Commercial applications may link against the library, provided modifications to the library are shared and users can relink.",
    obligations: [
      "Release modifications to the LGPL-2.1 library itself under LGPL-2.1.",
      "Allow end users to relink proprietary applications with a modified version of the library (e.g. dynamic linking or linkable object files).",
    ],
    warnings: [
      "Weak copyleft (LGPL-2.1): static linking into closed-source binaries requires providing relinkable object files or source code.",
    ],
  },
  "LGPL-3.0": {
    canonicalId: "LGPL-3.0",
    name: "GNU Lesser General Public License v3.0",
    category: "weak_copyleft",
    verdictSuffix: "Weak Copyleft (Library-Level)",
    summary:
      "Library-level weak copyleft OSI license. Commercial applications may link against the library, provided library changes are shared under LGPL-3.0 and relinking/installation terms are satisfied.",
    obligations: [
      "Release modifications to the LGPL-3.0 library under LGPL-3.0.",
      "Provide a mechanism for users to replace or relink the LGPL library (e.g. dynamic linking or object files) and preserve notices.",
    ],
    warnings: [
      "Weak copyleft (LGPL-3.0): static linking or locked-down devices require careful compliance with relinking and installation requirements.",
    ],
  },
  "EPL-2.0": {
    canonicalId: "EPL-2.0",
    name: "Eclipse Public License 2.0",
    category: "weak_copyleft",
    verdictSuffix: "Weak Copyleft (Module-Level)",
    summary:
      "Module-level weak copyleft OSI license. Commercial use is permitted; modifications to EPL-covered modules must be distributed under EPL-2.0.",
    obligations: [
      "Provide source code for modifications to EPL-2.0 covered modules under EPL-2.0.",
      "Include notices and disclaim liability on behalf of contributors when distributing commercially.",
    ],
    warnings: [
      "Weak copyleft (EPL-2.0): derivative changes to EPL-covered modules must remain under EPL-2.0.",
    ],
  },
  "EPL-1.0": {
    canonicalId: "EPL-1.0",
    name: "Eclipse Public License 1.0",
    category: "weak_copyleft",
    verdictSuffix: "Weak Copyleft (Module-Level)",
    summary:
      "Module-level weak copyleft OSI license; modifications to covered modules must remain under EPL-1.0.",
    obligations: [
      "Provide source code for modifications to EPL-1.0 covered modules under EPL-1.0.",
    ],
    warnings: [
      "Weak copyleft (EPL-1.0): modifications to covered modules carry reciprocal source disclosure obligations.",
    ],
  },
  "CDDL-1.0": {
    canonicalId: "CDDL-1.0",
    name: "Common Development and Distribution License 1.0",
    category: "weak_copyleft",
    verdictSuffix: "Weak Copyleft (File-Level)",
    summary:
      "File-level weak copyleft OSI license; modifications to CDDL files must be released under CDDL-1.0.",
    obligations: [
      "Share source code for modifications to CDDL-covered files under CDDL-1.0.",
    ],
    warnings: [
      "Weak copyleft (CDDL-1.0): file-level reciprocal obligations apply to modified files.",
    ],
  },
  "GPL-2.0": {
    canonicalId: "GPL-2.0",
    name: "GNU General Public License v2.0",
    category: "copyleft",
    verdictSuffix: "Strong Copyleft Warning",
    summary:
      "Strong copyleft OSI license. Commercial use is allowed, but distributing modified versions or derivative works requires releasing the combined work under GPL-2.0.",
    obligations: [
      "Distribute corresponding source code for derivative or combined works under GPL-2.0.",
      "Preserve copyright notices, state changes, and include the full GPL-2.0 license text.",
    ],
    warnings: [
      "Strong copyleft (GPL-2.0): incorporating or distributing this code in a proprietary product generally triggers full reciprocal open-source obligations.",
    ],
  },
  "GPL-3.0": {
    canonicalId: "GPL-3.0",
    name: "GNU General Public License v3.0",
    category: "copyleft",
    verdictSuffix: "Strong Copyleft Warning",
    summary:
      "Strong copyleft OSI license with explicit patent and anti-tivoization provisions. Distributing derivative works requires licensing the combined work under GPL-3.0.",
    obligations: [
      "Provide complete corresponding source code for derivative or combined works under GPL-3.0.",
      "Preserve notices, document changes, and provide installation information for consumer devices where applicable.",
    ],
    warnings: [
      "Strong copyleft (GPL-3.0): distributing derivative or linked proprietary works triggers reciprocal GPL-3.0 source disclosure obligations.",
    ],
  },
  "AGPL-3.0": {
    canonicalId: "AGPL-3.0",
    name: "GNU Affero General Public License v3.0",
    category: "copyleft",
    verdictSuffix: "Network Copyleft Warning",
    summary:
      "Strong network copyleft OSI license. Commercial use is allowed, but modifying and exposing the software over a network (SaaS/API/UI) triggers complete source disclosure obligations under AGPL-3.0.",
    obligations: [
      "Offer complete corresponding source code under AGPL-3.0 to all users interacting with a modified version remotely over a network.",
      "License distributed copies and derivative works as a whole under AGPL-3.0 with full notices.",
    ],
    warnings: [
      "AGPL-3.0 network-use trigger: hosting modified software as an API, web app, or SaaS service requires disclosing complete corresponding source code to network users.",
    ],
  },
  "BSL-1.1": {
    canonicalId: "BSL-1.1",
    name: "Business Source License 1.1",
    category: "source_available",
    verdictSuffix: "Source-Available (Non-OSI · Production Restricted)",
    summary:
      "Source-available license (not OSI-approved open source). Production and commercial use are restricted unless explicitly covered by the repository's Additional Use Grant or a separate commercial license until the Change Date.",
    obligations: [
      "Verify the repository's Additional Use Grant, Change Date, and Change License terms before any production deployment.",
      "Obtain a commercial license from the licensor for production uses outside the Additional Use Grant prior to the Change Date.",
    ],
    warnings: [
      "Source-available (BSL-1.1 / BUSL-1.1): NOT an OSI-approved permissive open-source license; production or competing SaaS use is restricted until the Change Date.",
    ],
  },
  "SSPL-1.0": {
    canonicalId: "SSPL-1.0",
    name: "Server Side Public License v1.0",
    category: "source_available",
    verdictSuffix: "Source-Available (Non-OSI · SaaS Restricted)",
    summary:
      "Source-available license (not OSI-approved open source). Section 13 imposes broad service-stack source disclosure obligations if you offer the software as a service to third parties.",
    obligations: [
      "If offering the program as a service to third parties, release the source code of all supporting management, orchestration, API, UI, and hosting software under SSPL-1.0 (or obtain a commercial license).",
    ],
    warnings: [
      "Source-available (SSPL-1.0): NOT OSI-approved open source; offering hosted or managed services triggers extreme full-stack source disclosure obligations.",
    ],
  },
  "Elastic-2.0": {
    canonicalId: "Elastic-2.0",
    name: "Elastic License 2.0",
    category: "source_available",
    verdictSuffix: "Source-Available (Non-OSI · Managed Service Restricted)",
    summary:
      "Source-available license (not OSI-approved open source) allowing internal use while prohibiting managed-service offerings and removal of license controls.",
    obligations: [
      "Do not provide the software to third parties as a hosted or managed service.",
      "Do not circumvent, obscure, or remove license key checks or copyright/licensing notices.",
    ],
    warnings: [
      "Source-available (Elastic-2.0): NOT OSI-approved open source; prohibits managed-service/SaaS offerings without a commercial agreement.",
    ],
  },
  "Llama-Community": {
    canonicalId: "Llama-Community",
    name: "Llama Community License",
    category: "source_available",
    verdictSuffix: "Source-Available / Custom Model License (MAU Threshold)",
    summary:
      "Custom model license (not OSI-approved open source) permitting many commercial uses subject to a 700M monthly active users (MAU) threshold, branding requirements, and an Acceptable Use Policy.",
    obligations: [
      "Comply with the Llama Acceptable Use Policy and display required 'Built with Llama' attribution where applicable.",
      "Request a separate commercial license from Meta if products or services exceed 700 million monthly active users (MAU).",
    ],
    warnings: [
      "Custom model license (Llama Community License): NOT OSI-approved open source; carries MAU threshold, branding, and Acceptable Use Policy restrictions.",
    ],
  },
  "CC-BY-NC": {
    canonicalId: "CC-BY-NC",
    name: "Creative Commons Attribution-NonCommercial",
    category: "source_available",
    verdictSuffix: "Non-Commercial License (Commercial Use Prohibited)",
    summary:
      "Non-commercial license restricting use to non-commercial purposes; commercial deployment requires separate permission from the licensor.",
    obligations: [
      "Restrict usage strictly to non-commercial purposes unless a separate commercial license is obtained.",
      "Provide attribution to the original author and indicate changes made.",
    ],
    warnings: [
      "Non-commercial restriction (CC-BY-NC): commercial use is prohibited without separate authorization from the copyright holder.",
    ],
  },
  "Fair-Source": {
    canonicalId: "Fair-Source",
    name: "Fair Source / Functional Source License (FSL)",
    category: "source_available",
    verdictSuffix: "Source-Available (Non-OSI · Non-Compete Restriction)",
    summary:
      "Source-available license (not OSI-approved open source) permitting internal and non-competing use while prohibiting competing commercial offerings until delayed open-source conversion.",
    obligations: [
      "Verify that your deployment does not constitute a competing commercial offering prior to the license conversion date.",
      "Retain license notices and verify the conversion schedule (typically 2 years to MIT or Apache-2.0).",
    ],
    warnings: [
      "Source-available (Fair Source / FSL): NOT OSI-approved open source; competing commercial use is restricted prior to the conversion date.",
    ],
  },
  "Sustainable-Use": {
    canonicalId: "Sustainable-Use",
    name: "Sustainable Use License (Fair-Code)",
    category: "source_available",
    verdictSuffix: "Source-Available / Fair-Code (Non-OSI)",
    summary:
      "Fair-code / source-available license (not OSI-approved open source) permitting source inspection and internal business use while restricting external commercial hosting or white-labeling.",
    obligations: [
      "Restrict use to internal business purposes unless a separate commercial license is obtained.",
      "Preserve copyright and license notices.",
    ],
    warnings: [
      "Source-available / Fair-Code (Sustainable Use License): NOT OSI-approved open source; restricts external commercial hosting, white-labeling, and resale.",
    ],
  },
  "Commons-Clause": {
    canonicalId: "Commons-Clause",
    name: "Commons Clause License Condition",
    category: "source_available",
    verdictSuffix: "Source-Available (Non-OSI · Commercial Sale Restricted)",
    summary:
      "Restrictive license addendum prohibiting selling the software or offering hosted services whose value derives primarily from the covered software.",
    obligations: [
      "Do not sell the software or offer commercial hosted services derived primarily from the software without a commercial license.",
    ],
    warnings: [
      "Source-available (Commons Clause): NOT OSI-approved open source; restricts commercial resale and hosted offerings.",
    ],
  },
  "PolyForm-Restricted": {
    canonicalId: "PolyForm-Restricted",
    name: "PolyForm Source-Available License",
    category: "source_available",
    verdictSuffix: "Source-Available (Non-OSI · Commercial Restrictions)",
    summary:
      "Source-available PolyForm license imposing non-commercial, small-business, or non-compete restrictions.",
    obligations: [
      "Review the exact PolyForm variant (Noncommercial, Small Business, Shield, or Strict) to verify eligibility for your organization.",
    ],
    warnings: [
      "Source-available (PolyForm): NOT OSI-approved open source; commercial eligibility depends on strict license conditions.",
    ],
  },
};

const ALIAS_TO_CATALOG_KEY: Record<string, string> = {
  // Permissive
  MIT: "MIT",
  "THE MIT LICENSE": "MIT",
  "MIT LICENSE": "MIT",
  "MIT-0": "MIT-0",
  "APACHE-2.0": "Apache-2.0",
  "APACHE 2.0": "Apache-2.0",
  "APACHE-2": "Apache-2.0",
  APACHE2: "Apache-2.0",
  "APACHE LICENSE 2.0": "Apache-2.0",
  "APACHE LICENSE, VERSION 2.0": "Apache-2.0",
  "BSD-2-CLAUSE": "BSD-2-Clause",
  "BSD-2-CLAUSE-FREEBSD": "BSD-2-Clause",
  "BSD-2-CLAUSE-PATENT": "BSD-2-Clause",
  "BSD 2-CLAUSE": "BSD-2-Clause",
  "BSD-3-CLAUSE": "BSD-3-Clause",
  "BSD-3-CLAUSE-CLEAR": "BSD-3-Clause",
  "BSD 3-CLAUSE": "BSD-3-Clause",
  "NEW BSD": "BSD-3-Clause",
  ISC: "ISC",
  "ISC LICENSE": "ISC",
  UNLICENSE: "Unlicense",
  "THE UNLICENSE": "Unlicense",
  "0BSD": "0BSD",
  "BSD-0-CLAUSE": "0BSD",
  "CC0-1.0": "CC0-1.0",
  CC0: "CC0-1.0",
  ZLIB: "Zlib",
  POSTGRESQL: "PostgreSQL",
  "BSL-1.0": "BSL-1.0",
  "BOOST-1.0": "BSL-1.0",
  "PYTHON-2.0": "Python-2.0",
  "PSF-2.0": "Python-2.0",
  "BLUEOAK-1.0.0": "BlueOak-1.0.0",
  NCSA: "NCSA",
  WTFPL: "WTFPL",

  // Weak copyleft
  "MPL-2.0": "MPL-2.0",
  "MPL-2.0-NO-COPYLEFT-EXCEPTION": "MPL-2.0",
  "MPL-1.1": "MPL-2.0",
  "LGPL-2.1": "LGPL-2.1",
  "LGPL-2.1-ONLY": "LGPL-2.1",
  "LGPL-2.1-OR-LATER": "LGPL-2.1",
  "LGPL-2.1+": "LGPL-2.1",
  "LGPL-2.0": "LGPL-2.1",
  "LGPL-2.0-ONLY": "LGPL-2.1",
  "LGPL-2.0-OR-LATER": "LGPL-2.1",
  "LGPL-3.0": "LGPL-3.0",
  "LGPL-3.0-ONLY": "LGPL-3.0",
  "LGPL-3.0-OR-LATER": "LGPL-3.0",
  "LGPL-3.0+": "LGPL-3.0",
  LGPLV3: "LGPL-3.0",
  "LGPLV2.1": "LGPL-2.1",
  "EPL-2.0": "EPL-2.0",
  "EPL-1.0": "EPL-1.0",
  "CDDL-1.0": "CDDL-1.0",
  "CDDL-1.1": "CDDL-1.0",

  // Strong copyleft
  "GPL-2.0": "GPL-2.0",
  "GPL-2.0-ONLY": "GPL-2.0",
  "GPL-2.0-OR-LATER": "GPL-2.0",
  "GPL-2.0+": "GPL-2.0",
  GPLV2: "GPL-2.0",
  "GPL-3.0": "GPL-3.0",
  "GPL-3.0-ONLY": "GPL-3.0",
  "GPL-3.0-OR-LATER": "GPL-3.0",
  "GPL-3.0+": "GPL-3.0",
  GPLV3: "GPL-3.0",
  "AGPL-3.0": "AGPL-3.0",
  "AGPL-3.0-ONLY": "AGPL-3.0",
  "AGPL-3.0-OR-LATER": "AGPL-3.0",
  "AGPL-3.0+": "AGPL-3.0",
  "AGPL-1.0": "AGPL-3.0",
  "AGPL-1.0-ONLY": "AGPL-3.0",
  "AGPL-1.0-OR-LATER": "AGPL-3.0",
  AGPLV3: "AGPL-3.0",

  // Source-available / non-commercial
  "BSL-1.1": "BSL-1.1",
  "BUSL-1.1": "BSL-1.1",
  "BUSINESS SOURCE LICENSE 1.1": "BSL-1.1",
  "SSPL-1.0": "SSPL-1.0",
  SSPL: "SSPL-1.0",
  "ELASTIC-2.0": "Elastic-2.0",
  ELV2: "Elastic-2.0",
  "ELASTIC LICENSE 2.0": "Elastic-2.0",
  "LLAMA-COMMUNITY": "Llama-Community",
  "LLAMA COMMUNITY LICENSE": "Llama-Community",
  "LLAMA-2": "Llama-Community",
  "LLAMA-3": "Llama-Community",
  "LLAMA-3.1": "Llama-Community",
  "LLAMA-3.2": "Llama-Community",
  "LLAMA-3.3": "Llama-Community",
  "LLAMA-4": "Llama-Community",
  "CC-BY-NC": "CC-BY-NC",
  "CC-BY-NC-4.0": "CC-BY-NC",
  "CC-BY-NC-3.0": "CC-BY-NC",
  "CC-BY-NC-2.0": "CC-BY-NC",
  "CC-BY-NC-SA-4.0": "CC-BY-NC",
  "CC-BY-NC-SA-3.0": "CC-BY-NC",
  "CC-BY-NC-ND-4.0": "CC-BY-NC",
  "CC-BY-NC-ND-3.0": "CC-BY-NC",
  "FAIR-SOURCE": "Fair-Source",
  "FAIR SOURCE": "Fair-Source",
  "FSL-1.0-MIT": "Fair-Source",
  "FSL-1.0-ALV2": "Fair-Source",
  "FSL-1.1-MIT": "Fair-Source",
  "FSL-1.1-ALV2": "Fair-Source",
  "SUSTAINABLE-USE": "Sustainable-Use",
  "SUSTAINABLE USE": "Sustainable-Use",
  "SUSTAINABLE-USE-LICENSE": "Sustainable-Use",
  "FAIR-CODE": "Sustainable-Use",
  FAIRCODE: "Sustainable-Use",
  "COMMONS-CLAUSE": "Commons-Clause",
  "POLYFORM-NONCOMMERCIAL-1.0.0": "PolyForm-Restricted",
  "POLYFORM-SMALL-BUSINESS-1.0.0": "PolyForm-Restricted",
  "POLYFORM-SHIELD-1.0.0": "PolyForm-Restricted",
  "POLYFORM-STRICT-1.0.0": "PolyForm-Restricted",
};

const UNASSERTED_VALUES = new Set([
  "",
  "NOASSERTION",
  "NONE",
  "OTHER",
  "UNKNOWN",
  "CUSTOM",
]);

const LINKING_EXCEPTIONS = new Set([
  "CLASSPATH-EXCEPTION-2.0",
  "GCC-EXCEPTION-3.1",
  "AUTOCONF-EXCEPTION-3.0",
  "LIBTOOL-EXCEPTION",
  "BISON-EXCEPTION-2.2",
  "WXWINDOWS-EXCEPTION-3.1",
]);

function dedupe(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function isUnassertedSpdx(raw?: string | null): boolean {
  const clean = (raw ?? "").trim().toUpperCase();
  if (UNASSERTED_VALUES.has(clean)) return true;
  if (/^SEE\s+LICEN[CS]E\s+IN\b/i.test(clean)) return true;
  return false;
}

function lookupSingleLicense(rawToken: string): {
  displayId: string;
  profile: LicenseProfile | null;
  isUnlicensedProprietary: boolean;
} {
  const clean = rawToken.trim();
  const upper = clean.toUpperCase();

  if (upper === "UNLICENSED" || upper === "PROPRIETARY") {
    return { displayId: clean, profile: null, isUnlicensedProprietary: true };
  }

  // Direct catalog alias match
  const directKey = ALIAS_TO_CATALOG_KEY[upper];
  if (directKey && LICENSE_CATALOG[directKey]) {
    const profile = LICENSE_CATALOG[directKey];
    // Preserve explicit SPDX variants like GPL-3.0-only, BUSL-1.1, FSL-1.1-MIT, CC-BY-NC-4.0
    const displayId = /^[A-Za-z0-9.+_-]+$/.test(clean)
      ? clean.includes("-") || clean.toUpperCase() === profile.canonicalId.toUpperCase()
        ? normalizeExactTokenCasing(clean, profile.canonicalId)
        : profile.canonicalId
      : profile.canonicalId;
    return { displayId, profile, isUnlicensedProprietary: false };
  }

  // Pattern-based fallback for common variant suffixes
  if (/^CC-BY-NC(?:-|$)/i.test(clean)) {
    return {
      displayId: clean.toUpperCase(),
      profile: LICENSE_CATALOG["CC-BY-NC"],
      isUnlicensedProprietary: false,
    };
  }
  if (/^FSL-\d+\.\d+-(?:MIT|ALV2)$/i.test(clean)) {
    return {
      displayId: clean.replace(/alv2$/i, "ALv2").replace(/mit$/i, "MIT").replace(/^fsl/i, "FSL"),
      profile: LICENSE_CATALOG["Fair-Source"],
      isUnlicensedProprietary: false,
    };
  }
  if (/^LLAMA[- ]?(?:[234](?:\.\d)?[- ]?)?COMMUNITY/i.test(clean)) {
    return {
      displayId: "Llama-Community",
      profile: LICENSE_CATALOG["Llama-Community"],
      isUnlicensedProprietary: false,
    };
  }
  if (/^AGPL(?:-|$)/i.test(clean)) {
    return {
      displayId: normalizeGplVariant(clean, "AGPL"),
      profile: LICENSE_CATALOG["AGPL-3.0"],
      isUnlicensedProprietary: false,
    };
  }
  if (/^LGPL-2(?:\.1)?(?:-|$)/i.test(clean)) {
    return {
      displayId: normalizeGplVariant(clean, "LGPL"),
      profile: LICENSE_CATALOG["LGPL-2.1"],
      isUnlicensedProprietary: false,
    };
  }
  if (/^LGPL-3(?:\.0)?(?:-|$)/i.test(clean)) {
    return {
      displayId: normalizeGplVariant(clean, "LGPL"),
      profile: LICENSE_CATALOG["LGPL-3.0"],
      isUnlicensedProprietary: false,
    };
  }
  if (/^GPL-2(?:\.0)?(?:-|$)/i.test(clean)) {
    return {
      displayId: normalizeGplVariant(clean, "GPL"),
      profile: LICENSE_CATALOG["GPL-2.0"],
      isUnlicensedProprietary: false,
    };
  }
  if (/^GPL-3(?:\.0)?(?:-|$)/i.test(clean)) {
    return {
      displayId: normalizeGplVariant(clean, "GPL"),
      profile: LICENSE_CATALOG["GPL-3.0"],
      isUnlicensedProprietary: false,
    };
  }
  if (/^POLYFORM-(?:NONCOMMERCIAL|SMALL-BUSINESS|SHIELD|STRICT)/i.test(clean)) {
    return {
      displayId: clean,
      profile: LICENSE_CATALOG["PolyForm-Restricted"],
      isUnlicensedProprietary: false,
    };
  }

  return { displayId: clean, profile: null, isUnlicensedProprietary: false };
}

function normalizeExactTokenCasing(token: string, canonicalId: string): string {
  const upper = token.toUpperCase();
  if (upper === canonicalId.toUpperCase()) return canonicalId;
  if (upper === "BUSL-1.1") return "BUSL-1.1";
  if (upper === "BSL-1.1") return "BSL-1.1";
  if (upper === "FSL-1.1-MIT") return "FSL-1.1-MIT";
  if (upper === "FSL-1.1-ALV2") return "FSL-1.1-ALv2";
  if (upper === "FSL-1.0-MIT") return "FSL-1.0-MIT";
  if (upper === "FSL-1.0-ALV2") return "FSL-1.0-ALv2";
  if (/^(?:A|L)?GPL-\d\.\d-(?:ONLY|OR-LATER)$/i.test(token)) {
    return token.replace(/^([a-z]+)/i, (m) => m.toUpperCase()).replace(/(ONLY|OR-LATER)$/i, (m) => m.toLowerCase());
  }
  if (/^CC-BY-NC/i.test(token)) return token.toUpperCase();
  return token;
}

function normalizeGplVariant(token: string, prefix: "GPL" | "LGPL" | "AGPL"): string {
  return token
    .replace(new RegExp(`^${prefix}`, "i"), prefix)
    .replace(/(ONLY|OR-LATER)$/i, (m) => m.toLowerCase());
}

// --- SPDX Expression Parser (Recursive Descent) ---

type ExprNode =
  | { type: "license"; id: string; exception?: string }
  | { type: "and"; left: ExprNode; right: ExprNode }
  | { type: "or"; left: ExprNode; right: ExprNode };

type Token =
  | { kind: "lparen" }
  | { kind: "rparen" }
  | { kind: "and" }
  | { kind: "or" }
  | { kind: "with" }
  | { kind: "ident"; value: string };

function tokenizeSpdxExpression(raw: string): Token[] {
  // Support legacy Cargo/npm slash dual syntax like "MIT/Apache-2.0" or "MIT / Apache-2.0"
  // only when the whole string doesn't look like a URL or file path.
  let normalized = raw.trim();
  if (!/https?:\/\//i.test(normalized) && !/^SEE\s+LICEN[CS]E\s+IN\b/i.test(normalized)) {
    normalized = normalized.replace(
      /(?<=[A-Za-z0-9.+_-])\s*\/\s*(?=[A-Za-z0-9.+_-])/g,
      " OR "
    );
  }

  const tokens: Token[] = [];
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "(") {
      tokens.push({ kind: "lparen" });
      i++;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen" });
      i++;
      continue;
    }
    let start = i;
    while (i < normalized.length && !/[\s()]/.test(normalized[i])) {
      i++;
    }
    const word = normalized.slice(start, i);
    const upper = word.toUpperCase();
    if (upper === "AND") {
      tokens.push({ kind: "and" });
    } else if (upper === "OR") {
      tokens.push({ kind: "or" });
    } else if (upper === "WITH") {
      tokens.push({ kind: "with" });
    } else {
      tokens.push({ kind: "ident", value: word });
    }
  }
  return tokens;
}

const MAX_SPDX_EXPR_LENGTH = 2048;
const MAX_SPDX_TOKENS = 256;
const MAX_AST_NODES = 128;
const MAX_PARSE_DEPTH = 64;
const MAX_DISPLAY_ID_LENGTH = 160;

function truncateDisplayId(raw: string): string {
  return raw.length > MAX_DISPLAY_ID_LENGTH
    ? `${raw.slice(0, MAX_DISPLAY_ID_LENGTH - 3)}...`
    : raw;
}

interface ParsedSpdxExpression {
  ast: ExprNode | null;
  limitExceeded: boolean;
}

function parseSpdxExpression(raw: string): ParsedSpdxExpression {
  const trimmed = raw.trim();
  if (!trimmed) return { ast: null, limitExceeded: false };

  if (trimmed.length > MAX_SPDX_EXPR_LENGTH) {
    return { ast: null, limitExceeded: true };
  }

  // If the whole string directly matches a multi-word license alias (e.g. "Business Source License 1.1")
  if (ALIAS_TO_CATALOG_KEY[trimmed.toUpperCase()]) {
    return { ast: { type: "license", id: trimmed }, limitExceeded: false };
  }

  const tokens = tokenizeSpdxExpression(trimmed);
  if (tokens.length === 0) return { ast: null, limitExceeded: false };
  if (tokens.length > MAX_SPDX_TOKENS) {
    return { ast: null, limitExceeded: true };
  }

  let pos = 0;
  let nodeCount = 0;
  let limitExceeded = false;

  function peek(): Token | undefined {
    return tokens[pos];
  }

  function consume(): Token {
    return tokens[pos++];
  }

  function parseOr(depth: number): ExprNode | null {
    if (depth > MAX_PARSE_DEPTH) {
      limitExceeded = true;
      return null;
    }
    let left = parseAnd(depth);
    if (!left) return null;
    while (peek()?.kind === "or") {
      consume();
      const right = parseAnd(depth);
      if (!right) return null;
      nodeCount += 1;
      if (nodeCount > MAX_AST_NODES) {
        limitExceeded = true;
        return null;
      }
      left = { type: "or", left, right };
    }
    return left;
  }

  function parseAnd(depth: number): ExprNode | null {
    if (depth > MAX_PARSE_DEPTH) {
      limitExceeded = true;
      return null;
    }
    let left = parsePrimary(depth);
    if (!left) return null;
    while (peek()?.kind === "and") {
      consume();
      const right = parsePrimary(depth);
      if (!right) return null;
      nodeCount += 1;
      if (nodeCount > MAX_AST_NODES) {
        limitExceeded = true;
        return null;
      }
      left = { type: "and", left, right };
    }
    return left;
  }

  function parsePrimary(depth: number): ExprNode | null {
    if (depth > MAX_PARSE_DEPTH) {
      limitExceeded = true;
      return null;
    }
    const tok = peek();
    if (!tok) return null;
    if (tok.kind === "lparen") {
      if (depth >= MAX_PARSE_DEPTH) {
        limitExceeded = true;
        return null;
      }
      consume();
      const inner = parseOr(depth + 1);
      if (!inner) return null;
      if (peek()?.kind === "rparen") {
        consume();
      }
      return inner;
    }
    if (tok.kind === "ident") {
      consume();
      const parts = [tok.value];
      // Merge consecutive non-operator identifiers (e.g., "Llama Community License")
      while (peek()?.kind === "ident") {
        parts.push((consume() as { kind: "ident"; value: string }).value);
      }
      const id = parts.join(" ");
      nodeCount += 1;
      if (nodeCount > MAX_AST_NODES) {
        limitExceeded = true;
        return null;
      }
      if (peek()?.kind === "with") {
        consume();
        const excParts: string[] = [];
        while (peek()?.kind === "ident") {
          excParts.push((consume() as { kind: "ident"; value: string }).value);
        }
        if (excParts.length > 0) {
          return { type: "license", id, exception: excParts.join(" ") };
        }
      }
      return { type: "license", id };
    }
    return null;
  }

  const ast = parseOr(0);
  if (limitExceeded) {
    return { ast: null, limitExceeded: true };
  }
  if (!ast || pos < tokens.length) {
    return { ast: { type: "license", id: truncateDisplayId(trimmed) }, limitExceeded: false };
  }
  return { ast, limitExceeded: false };
}

function buildLimitExceededEval(): EvalNodeResult {
  return {
    chosenId: null,
    detectedIds: [],
    category: "unknown",
    score: CATEGORY_SCORE.unknown,
    commercialFriendly: false,
    verdict: "Unparseable / Overly Complex SPDX Expression",
    summary:
      "The provided SPDX expression exceeded maximum safe nesting depth or token limits and could not be safely parsed.",
    obligations: [
      "Provide a concise standard SPDX expression or inspect the repository LICENSE file directly.",
    ],
    warnings: [
      `SPDX expression exceeded safe parser limits (max depth ${MAX_PARSE_DEPTH}, max tokens ${MAX_SPDX_TOKENS}, max length ${MAX_SPDX_EXPR_LENGTH}).`,
    ],
    isCompound: false,
  };
}

interface EvalNodeResult {
  chosenId: string | null;
  detectedIds: string[];
  category: LicenseCategory;
  score: number;
  commercialFriendly: boolean;
  verdict: string;
  summary: string;
  obligations: string[];
  warnings: string[];
  isCompound: boolean;
}

function evalSingleNode(id: string, exception?: string): EvalNodeResult {
  if (isUnassertedSpdx(id)) {
    const isSeeLicense = /^SEE\s+LICEN[CS]E\s+IN\b/i.test(id.trim());
    return {
      chosenId: null,
      detectedIds: [],
      category: "unknown",
      score: CATEGORY_SCORE.unknown,
      commercialFriendly: false,
      verdict: "Unknown / Unspecified License",
      summary: isSeeLicense
        ? `Manifest points to an external license reference ("${id.trim()}") without an inline SPDX identifier.`
        : "No standard SPDX license identifier was provided or asserted.",
      obligations: [
        "Inspect the repository's LICENSE file directly before commercial use or redistribution.",
      ],
      warnings: [
        isSeeLicense
          ? `External license pointer ("${id.trim()}"): inspect the referenced file directly.`
          : "License is missing or unasserted (NOASSERTION); copyright defaults to all rights reserved until verified.",
      ],
      isCompound: false,
    };
  }

  const { displayId, profile, isUnlicensedProprietary } = lookupSingleLicense(id);
  const fullDisplayId = exception ? `${displayId} WITH ${exception}` : displayId;

  if (isUnlicensedProprietary) {
    return {
      chosenId: displayId,
      detectedIds: [displayId],
      category: "unknown",
      score: CATEGORY_SCORE.unknown,
      commercialFriendly: false,
      verdict: `${displayId} · Proprietary / No License Granted`,
      summary:
        "Declares proprietary / UNLICENSED status (all rights reserved, distinct from the public-domain 'Unlicense'). Commercial use or redistribution requires explicit permission.",
      obligations: [
        "Obtain explicit written authorization or a commercial license from the copyright holder before use or redistribution.",
      ],
      warnings: [
        `Proprietary / ${displayId}: no open-source usage or redistribution rights are granted (do not confuse with the public-domain 'Unlicense').`,
      ],
      isCompound: false,
    };
  }

  if (!profile) {
    return {
      chosenId: fullDisplayId,
      detectedIds: [fullDisplayId],
      category: "unknown",
      score: CATEGORY_SCORE.unknown,
      commercialFriendly: false,
      verdict: `${fullDisplayId} · Custom / Unrecognized License`,
      summary: `Unrecognized or custom license identifier "${fullDisplayId}". Review the full license text before commercial adoption.`,
      obligations: [
        "Inspect the complete license text and any custom terms before commercial use or redistribution.",
      ],
      warnings: [
        `Unrecognized SPDX identifier "${fullDisplayId}": commercial permissions and obligations cannot be automatically confirmed.`,
      ],
      isCompound: false,
    };
  }

  // Handle SPDX WITH exceptions cleanly
  let category = profile.category;
  let score = CATEGORY_SCORE[category];
  let commercialFriendly = category === "permissive";
  let verdict = `${fullDisplayId} · ${profile.verdictSuffix}`;
  let summary = profile.summary;
  const obligations = [...profile.obligations];
  const warnings = [...profile.warnings];

  if (exception) {
    const excUpper = exception.trim().toUpperCase();
    if (excUpper === "COMMONS-CLAUSE" || excUpper.includes("COMMONS-CLAUSE")) {
      const cc = LICENSE_CATALOG["Commons-Clause"];
      category = "source_available";
      score = CATEGORY_SCORE.source_available;
      commercialFriendly = false;
      verdict = `${fullDisplayId} · ${cc.verdictSuffix}`;
      summary = `${profile.name} combined with the Commons Clause restriction (non-OSI source-available): prohibits commercial resale and hosted services primarily deriving value from the software.`;
      obligations.push(...cc.obligations);
      warnings.push(...cc.warnings);
    } else if (category === "copyleft" && LINKING_EXCEPTIONS.has(excUpper)) {
      category = "weak_copyleft";
      score = CATEGORY_SCORE.weak_copyleft;
      commercialFriendly = false;
      verdict = `${fullDisplayId} · Weakened Copyleft (Linking Exception)`;
      summary = `${profile.name} with ${exception}, permitting linking into independent modules without propagating copyleft across the linking boundary.`;
      obligations.push(
        `Verify that your usage stays within the boundaries of ${exception}.`
      );
      warnings.length = 0;
      warnings.push(
        `Copyleft with exception (${fullDisplayId}): modifications to the covered component remain copyleft; confirm linking-exception scope.`
      );
    } else {
      obligations.push(
        `Verify the terms of the SPDX exception "${exception}" alongside ${displayId}.`
      );
    }
  }

  return {
    chosenId: fullDisplayId,
    detectedIds: [fullDisplayId],
    category,
    score,
    commercialFriendly,
    verdict,
    summary,
    obligations: dedupe(obligations),
    warnings: dedupe(warnings),
    isCompound: false,
  };
}

function evalAst(node: ExprNode, depth = 0): EvalNodeResult {
  if (depth > MAX_AST_NODES) {
    return buildLimitExceededEval();
  }
  if (node.type === "license") {
    return evalSingleNode(node.id, node.exception);
  }

  const left = evalAst(node.left, depth + 1);
  const right = evalAst(node.right, depth + 1);
  const detectedIds = dedupe([...left.detectedIds, ...right.detectedIds]);

  if (node.type === "or") {
    // Choose the more favorable option (lower OR_PREFERENCE_RANK)
    const chosen =
      OR_PREFERENCE_RANK[left.category] <= OR_PREFERENCE_RANK[right.category]
        ? left
        : right;
    const other = chosen === left ? right : left;
    const obligations = dedupe([
      ...chosen.obligations,
      chosen.chosenId
        ? `Dual-licensed (OR): explicitly elect and document "${chosen.chosenId}" compliance when integrating.`
        : "Dual-licensed (OR): confirm which license option you elect and retain its required notices.",
    ]);
    const warnings = [...chosen.warnings];
    if (other.category === "copyleft" || other.category === "source_available") {
      warnings.push(
        `Alternative option (${other.chosenId ?? other.category}) is ${other.category.replace("_", " ")}; ensure you explicitly elect ${chosen.chosenId ?? chosen.category}.`
      );
    }
    return {
      chosenId: chosen.chosenId,
      detectedIds,
      category: chosen.category,
      score: chosen.score,
      commercialFriendly: chosen.commercialFriendly,
      verdict:
        chosen.category === "permissive"
          ? `Dual-Licensed (${detectedIds.join(" OR ")}) · Permissive Option Available`
          : `Dual-Licensed (${detectedIds.join(" OR ")}) · Best Option: ${chosen.verdict}`,
      summary: `Dual/multi-license OR expression allowing you to choose the most favorable option (${chosen.chosenId ?? chosen.category}). ${chosen.summary}`,
      obligations,
      warnings: dedupe(warnings),
      isCompound: true,
    };
  }

  // AND expression: ALL terms apply simultaneously
  const stricter =
    AND_STRICTNESS_RANK[left.category] >= AND_STRICTNESS_RANK[right.category]
      ? left
      : right;
  const minScore = Math.min(left.score, right.score);
  const commercialFriendly =
    left.commercialFriendly && right.commercialFriendly && stricter.category === "permissive";

  const obligations = dedupe([
    ...left.obligations,
    ...right.obligations,
    "Compound/component-scoped (AND): obligations of EVERY listed license apply simultaneously.",
  ]);
  const warnings = dedupe([...left.warnings, ...right.warnings]);

  if (stricter.category !== "permissive") {
    warnings.push(
      `Compound / component-scoped license requirement (${detectedIds.join(" AND ")}): restrictive ${stricter.category.replace("_", " ")} terms (${stricter.chosenId ?? stricter.category}) apply alongside other components.`
    );
  }

  let verdict: string;
  if (stricter.category === "permissive") {
    verdict = `Compound Permissive (${detectedIds.join(" AND ")}) · Commercial-Friendly`;
  } else if (stricter.category === "weak_copyleft") {
    verdict = `Mixed / Component-Scoped (${detectedIds.join(" AND ")}) · Weak Copyleft Applies`;
  } else if (stricter.category === "copyleft") {
    verdict = `Mixed / Component-Scoped (${detectedIds.join(" AND ")}) · Copyleft Warning`;
  } else if (stricter.category === "source_available") {
    verdict = `Mixed / Component-Scoped (${detectedIds.join(" AND ")}) · Source-Available Restriction`;
  } else {
    verdict = `Mixed / Component-Scoped (${detectedIds.join(" AND ")}) · Verify Unresolved Terms`;
  }

  return {
    chosenId: stricter.chosenId,
    detectedIds,
    category: stricter.category,
    score: minScore,
    commercialFriendly,
    verdict,
    summary: `Compound AND expression requiring compliance with all components (${detectedIds.join(" AND ")}). Overall commercial posture is governed by the strictest component (${stricter.chosenId ?? stricter.category}).`,
    obligations,
    warnings: dedupe(warnings),
    isCompound: true,
  };
}

// --- License Text Inspection & Trap Detection ---

interface TextDetectionResult {
  detectedIds: string[];
  spdxHeaderExpr: string | null;
  hasComponentScopingCue: boolean;
  hasCommercialRestrictionClause: boolean;
  commercialRestrictionNotes: string[];
}

const COMPONENT_SCOPING_RE =
  /(?:(?<![.@])\bstudio(?:\s+(?:ui|edition|app|frontend|folder|directory)\b|\/)|\benterprise(?:\s+(?:edition|folder|directory|module|features?)\b|\/)|\b(?:component[- ]scoped|subdirector(?:y|ies)|optional\s+components?|except\s+(?:as\s+noted(?:\s+(?:below|in))?|for\s+(?:the\s+)?(?:following|files|directories|modules|components|enterprise|studio|third[- ]party|models?|weights?))|separate\s+(?:commercial\s+)?license(?!\s+agreement\s+you\s+may\s+have\s+executed)|dual[- ]licens(?:e|ed|ing)|under\s+the\s+following\s+licenses|core\s+(?:package|library|code)\s+is)\b)/i;

const COMMERCIAL_RESTRICTION_PATTERNS: Array<{ re: RegExp; note: string }> = [
  {
    re: /\b(?:strictly\s+)?non[- ]commercial\s+(?:use|purposes?)\s+only\b|\bnot\s+(?:be\s+)?used\s+for\s+commercial\s+purposes\b|\bprohibits?\s+commercial\s+use\b/i,
    note: "License text contains a non-commercial usage restriction.",
  },
  {
    re: /\b(?:require|obtain|need)s?\s+a\s+(?:separate\s+)?commercial\s+license\b|\bcommercial\s+license\s+(?:is\s+required|must\s+be\s+obtained)\b|\bcontact\s+[^.\n]{0,60}\bfor\s+a\s+commercial\s+license\b/i,
    note: "License text states that a separate commercial license is required for certain uses or editions.",
  },
  {
    re: /\b\d+\s*(?:million|m|k)\s+monthly\s+active\s+users\b|\b(?:monthly|annual)\s+revenue\s+exceed(?:ing|s)?\b/i,
    note: "License text includes an MAU or revenue commercial threshold requiring a separate license.",
  },
  {
    re: /\bmay\s+not\s+(?:use\s+[^.\n]{0,60}\bto\s+)?(?:provide|offer|operate)\s+[^.\n]{0,60}\b(?:(?:hosted|managed)\s+service|multi[- ]tenant(?:\s+(?:service|environment|saas))?)\b|\bprohibit(?:s|ed)?\s+[^.\n]{0,40}\bmulti[- ]tenant\b/i,
    note: "License text restricts offering the software as a hosted, managed, or multi-tenant service.",
  },
  {
    re: /\bmodified\s+version\s+of\s+(?:the\s+)?(?:apache|mit|bsd)[^.\n]{0,100}\badditional\s+(?:conditions?|terms?|restrictions?)\b|\bbased\s+on\s+(?:the\s+)?(?:apache|mit|bsd)[^.\n]{0,100}\badditional\s+(?:commercial\s+)?(?:conditions?|restrictions?)\b/i,
    note: "License text declares a modified permissive license with additional non-OSI conditions.",
  },
  {
    re: /\bmay\s+not\s+(?:remove|alter|modify|obscure)\s+[^.\n]{0,60}\b(?:logo|branding|powered\s+by)\b/i,
    note: "License text adds branding/logo preservation restrictions beyond standard OSI permissive licenses.",
  },
  {
    re: /\b(?:valid|active)\s+(?:[A-Za-z0-9_-]+\s+){0,3}(?:enterprise|commercial|paid)\s+license\b|\b(?:enterprise|commercial)\s+license\s+(?:agreement|key)\b|\bactive\s+paid\s+subscription\b/i,
    note: "License text requires a valid enterprise, commercial, or paid license/subscription.",
  },
  {
    re: /\bforbidden\s+to\s+copy,\s*merge,\s*publish,\s*distribute,\s*sublicense\b|\bmay\s+only\s+be\s+used[^.\n]{0,120}\b(?:enterprise\s+license|applicable\s+agreement)\b/i,
    note: "License text restricts use or redistribution to parties covered by a separate enterprise agreement.",
  },
];

const REFERENCED_SUBDIR_LICENSE_RE =
  /(?:^|[\s"'`(])(\.?\/?(?:[A-Za-z0-9_.-]+\/){1,5}(?:LICENSE|LICENCE|COPYING)(?:[._-][A-Za-z0-9._-]+)?)(?=$|[\s"'`),.;:])/gi;

const REFERENCED_ROOT_SECONDARY_LICENSE_RE =
  /(?:^|[\s"'`(])(\.?\/?(?:LICENSE|LICENCE)[_-](?:EE|ENTERPRISE|COMMERCIAL|PRO|CLOUD|SAAS)(?:\.[A-Za-z0-9]+)?)(?=$|[\s"'`),.;:])/gi;

const REFERENCED_SCOPE_CONTEXT_RE =
  /\b(?:licensed?\s+under|governed\s+by|defined\s+in|found\s+in|see\b|subject\s+to|resides?\s+under|portions?\b|director(?:y|ies)|subdirector(?:y|ies)|enterprise|ee\/|studio\/|separate\s+license)\b/i;

const GENERIC_ROOT_LICENSE_FILES = new Set([
  "license",
  "license.md",
  "license.txt",
  "licence",
  "licence.md",
  "licence.txt",
  "copying",
  "copying.md",
  "copying.txt",
]);

function normalizeReferencedLicensePath(raw: string): string | null {
  const cleaned = raw.trim().replace(/^(?:\.\/|\/)+/, "");
  if (!cleaned || cleaned.length > 120) return null;
  if (cleaned.includes("://") || cleaned.includes("?") || cleaned.includes("#")) return null;
  if (/[\x00-\x1f\x7f\\\s]/.test(cleaned)) return null;
  const segments = cleaned.split("/");
  if (segments.length > 5) return null;
  if (segments.some((s) => !s || s === "." || s === "..")) return null;
  if (segments.length === 1 && GENERIC_ROOT_LICENSE_FILES.has(cleaned.toLowerCase())) return null;
  return cleaned;
}

/**
 * Extracts explicit in-repo secondary license file references from root LICENSE text
 * (e.g. `ee/LICENSE`, `packages/ee/LICENSE`, `studio/LICENSE.AGPL-3.0`, `LICENSE-EE`).
 * Never matches generic third-party prose without an explicit repo-relative path and caps at 3.
 */
export function extractReferencedLicensePaths(rawText: string): string[] {
  if (!rawText || typeof rawText !== "string") return [];
  const text = rawText.slice(0, 64 * 1024);
  const found: string[] = [];
  const seen = new Set<string>();

  const scanRegex = (re: RegExp) => {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(text)) !== null && found.length < 3) {
      const candidateRaw = match[1];
      if (!candidateRaw) continue;
      const start = Math.max(0, match.index - 160);
      const end = Math.min(text.length, match.index + match[0].length + 160);
      const context = text.slice(start, end);
      const normalized = normalizeReferencedLicensePath(candidateRaw);
      if (!normalized) continue;
      const lower = normalized.toLowerCase();
      if (seen.has(lower)) continue;
      if (!REFERENCED_SCOPE_CONTEXT_RE.test(context)) continue;
      seen.add(lower);
      found.push(normalized);
    }
  };

  scanRegex(REFERENCED_SUBDIR_LICENSE_RE);
  if (found.length < 3) {
    scanRegex(REFERENCED_ROOT_SECONDARY_LICENSE_RE);
  }
  return found;
}

function stripDelayedConversionClauses(text: string): string {
  // BSL-1.1 / FSL / Fair Source files reference their future post-conversion license
  // (e.g. "Change License: Apache License, Version 2.0" or a trailing "Future License" section).
  // Strip those references before scanning for secondary active licenses to avoid false dual-license hits.
  return text
    .replace(/^[ \t]*(?:#{1,3}[ \t]*)?future\s+license\b[\s\S]*$/im, "")
    .replace(/^[ \t]*(?:change|future)\s+license\s*:.*$/gim, "")
    .replace(
      /\b(?:converts?|converted|becomes?)\s+(?:automatically\s+)?(?:to|into)\s+(?:the\s+)?(?:apache|mit|gnu|gpl|mpl|bsd)[^.\n]*/gi,
      ""
    );
}

function detectLicensesFromText(rawText: string): TextDetectionResult {
  const text = rawText.slice(0, 64 * 1024);
  const detected: string[] = [];

  // 1. Check explicit SPDX-License-Identifier header (bounded single-line match to avoid backtracking)
  let spdxHeaderExpr: string | null = null;
  const spdxHeaderMatch = text.match(/SPDX-License-Identifier:[ \t]*([^\r\n]{1,256})/i);
  if (spdxHeaderMatch && spdxHeaderMatch[1]) {
    const candidate = spdxHeaderMatch[1]
      .replace(/\*\/.*$/, "")
      .trim()
      .replace(/[.,;]+$/, "");
    if (
      candidate &&
      /^[A-Za-z0-9.+_() \t/-]+$/.test(candidate) &&
      !isUnassertedSpdx(candidate)
    ) {
      spdxHeaderExpr = candidate;
    }
  }

  // 2. Detect Source-Available / Non-Commercial licenses first
  const isBsl11 =
    /\bbusiness\s+source\s+license\s*(?:v?1\.1)?\b/i.test(text) ||
    /\bBUSL-1\.1\b/i.test(text) ||
    /\bBSL-1\.1\b/i.test(text) ||
    (/\badditional\s+use\s+grant\b/i.test(text) &&
      /\bchange\s+date\b/i.test(text) &&
      /\bchange\s+license\b/i.test(text));
  if (isBsl11) detected.push("BSL-1.1");

  const isSspl =
    /\bserver\s+side\s+public\s+license\b/i.test(text) ||
    /\bSSPL(?:[- ]?v?1(?:\.0)?)?\b/i.test(text);
  if (isSspl) detected.push("SSPL-1.0");

  const isElastic =
    /\belastic\s+license\s*2\.0\b/i.test(text) ||
    /\bElastic-2\.0\b/i.test(text) ||
    (/\bELv2\b/.test(text) && /managed\s+service|elastic/i.test(text));
  if (isElastic) detected.push("Elastic-2.0");

  const isFsl =
    /\bfunctional\s+source\s+license\b/i.test(text) ||
    /\bfair\s+source\s+license\b/i.test(text) ||
    /\bFSL-1\.[01]-(?:MIT|ALv2)\b/i.test(text) ||
    (/\bfair\s+source\b/i.test(text) && /\bcompeting\s+use\b/i.test(text));
  if (isFsl) {
    const fslMatch = text.match(/\b(FSL-1\.[01]-(?:MIT|ALv2))\b/i);
    if (fslMatch) {
      detected.push(
        fslMatch[1].replace(/^fsl/i, "FSL").replace(/mit$/i, "MIT").replace(/alv2$/i, "ALv2")
      );
    } else if (/functional\s+source\s+license[\s\S]{0,80}\bmit\s+future\s+license\b/i.test(text)) {
      detected.push("FSL-1.1-MIT");
    } else if (/functional\s+source\s+license[\s\S]{0,80}\bapache\s+2\.0\s+future\s+license\b/i.test(text)) {
      detected.push("FSL-1.1-ALv2");
    } else {
      detected.push("Fair-Source");
    }
  }

  const isSustainableUse =
    /\bsustainable\s+use\s+license\b/i.test(text) ||
    (/\bfair[\s-]*code\b/i.test(text) && /\binternal\s+business\s+purposes?\b/i.test(text));
  if (isSustainableUse) detected.push("Sustainable-Use");

  const isLlama =
    /\bllama\s+(?:[234](?:\.\d)?\s+)?community\s+license\b/i.test(text) ||
    (/\bbuilt\s+with\s+llama\b/i.test(text) && /\b700\s+million\s+monthly\s+active\s+users\b/i.test(text));
  if (isLlama) detected.push("Llama-Community");

  const isCcByNc =
    /\bcreative\s+commons\s+attribution[- ]noncommercial\b/i.test(text) ||
    /\bCC[- ]BY[- ]NC(?:-(?:SA|ND))?(?:-\d\.\d)?\b/i.test(text) ||
    /creativecommons\.org\/licenses\/by-nc(?:-(?:sa|nd))?\/\d\.\d/i.test(text);
  if (isCcByNc) {
    const ccMatch = text.match(/\b(CC[- ]BY[- ]NC(?:-(?:SA|ND))?(?:-\d\.\d)?)\b/i);
    detected.push(ccMatch ? ccMatch[1].replace(/\s+/g, "-").toUpperCase() : "CC-BY-NC");
  }

  const isCommonsClause =
    /\b"commons\s+clause"\s+license\s+condition\b/i.test(text) ||
    (/\bcommons\s+clause\b/i.test(text) && /\bsell\s+the\s+software\b/i.test(text));
  if (isCommonsClause) detected.push("Commons-Clause");

  // Strip delayed conversion lines ("Change License: ...") when BSL-1.1 or Fair-Source is detected
  const scanBody = isBsl11 || isFsl ? stripDelayedConversionClauses(text) : text;

  // 3. Detect Copyleft & Weak Copyleft licenses carefully (prevent AGPL/LGPL from self-triggering GPL)
  const isAgpl =
    /\bgnu\s+affero\s+general\s+public\s+license\b/i.test(scanBody) ||
    /\bAGPL(?:[- ]?v?3(?:\.0)?(?:-(?:only|or-later))?)\b/i.test(scanBody);
  if (isAgpl) detected.push("AGPL-3.0");

  const isLgpl3 =
    /\bgnu\s+lesser\s+general\s+public\s+license[\s\S]{0,160}\bversion\s+3\b/i.test(scanBody) ||
    /\bLGPL[- ]?v?3(?:\.0)?(?:-(?:only|or-later))?\b/i.test(scanBody);
  const isLgpl21 =
    /\bgnu\s+lesser\s+general\s+public\s+license[\s\S]{0,160}\bversion\s+2\.1\b/i.test(scanBody) ||
    /\bLGPL[- ]?v?2\.1(?:-(?:only|or-later))?\b/i.test(scanBody);
  if (isLgpl3) detected.push("LGPL-3.0");
  if (isLgpl21) detected.push("LGPL-2.1");

  // Remove Affero/Lesser occurrences and AGPL/LGPL cross-references before probing standalone GPL
  const isFullAgplOrLgplDocument =
    (isAgpl && /\bremote\s+network\s+interaction\b/i.test(scanBody)) ||
    ((isLgpl3 || isLgpl21) && /\badditional\s+permissions\s+on\s+top\s+of\b/i.test(scanBody));

  if (!isFullAgplOrLgplDocument) {
    const gplProbe = scanBody
      .replace(/\bgnu\s+(?:affero|lesser)\s+general\s+public\s+license\b/gi, "")
      .replace(/\b[AL]GPL[- ]?v?\d(?:\.\d)?(?:-(?:only|or-later))?\b/gi, "");

    const isGpl3 =
      /\bgnu\s+general\s+public\s+license[\s\S]{0,160}\bversion\s+3\b/i.test(gplProbe) ||
      /\bGPL[- ]?v?3(?:\.0)?(?:-(?:only|or-later))?\b/i.test(gplProbe);
    const isGpl2 =
      /\bgnu\s+general\s+public\s+license[\s\S]{0,160}\bversion\s+2(?:\.0)?(?!\.1)\b/i.test(gplProbe) ||
      /\bGPL[- ]?v?2(?:\.0)?(?!\.1)(?:-(?:only|or-later))?\b/i.test(gplProbe);
    if (isGpl3) detected.push("GPL-3.0");
    if (isGpl2) detected.push("GPL-2.0");
  }

  const isMpl2 =
    /\bmozilla\s+public\s+license[\s\S]{0,120}\bversion\s+2\.0\b/i.test(scanBody) ||
    /\bMPL[- ]2\.0\b/i.test(scanBody);
  if (isMpl2) detected.push("MPL-2.0");

  const isEpl2 =
    /\beclipse\s+public\s+license[\s\S]{0,120}\b2\.0\b/i.test(scanBody) ||
    /\bEPL[- ]2\.0\b/i.test(scanBody);
  if (isEpl2) detected.push("EPL-2.0");

  // 4. Detect Permissive licenses
  const isApache2 =
    /\bapache\s+license[\s,]*version\s+2\.0\b/i.test(scanBody) ||
    /https?:\/\/www\.apache\.org\/licenses\/LICENSE-2\.0/i.test(scanBody) ||
    /\bApache-2\.0\b/i.test(scanBody);
  if (isApache2) detected.push("Apache-2.0");

  const isMit =
    /permission\s+is\s+hereby\s+granted,\s+free\s+of\s+charge,\s+to\s+any\s+person\s+obtaining\s+a\s+copy/i.test(
      scanBody
    ) ||
    /\b(?:the\s+)?mit\s+license\b/i.test(scanBody);
  if (isMit) detected.push("MIT");

  const is0Bsd =
    /\b(?:bsd\s+zero\s+clause|zero[- ]clause\s+bsd)\b/i.test(scanBody) ||
    /\b0BSD\b/.test(scanBody) ||
    /permission\s+to\s+use,\s+copy,\s+modify,\s+and\/or\s+distribute\s+this\s+software\s+for\s+any\s+purpose\s+with\s+or\s+without\s+fee\s+is\s+hereby\s+granted\.\s+the\s+software\s+is\s+provided/i.test(
      scanBody
    );
  if (is0Bsd) detected.push("0BSD");

  const isIsc =
    !is0Bsd &&
    (/\bisc\s+license\b/i.test(scanBody) ||
      /permission\s+to\s+use,\s+copy,\s+modify,\s+and(?:\/or)?\s+distribute\s+this\s+software\s+for\s+any\s+purpose\s+with\s+or\s+without\s+fee\s+is\s+hereby\s+granted,\s+provided\s+that\s+the\s+above\s+copyright\s+notice/i.test(
        scanBody
      ));
  if (isIsc) detected.push("ISC");

  const isBsdRedist =
    /redistribution\s+and\s+use\s+in\s+source\s+and\s+binary\s+forms/i.test(scanBody);
  const isBsd3 =
    /\bBSD[- ]3[- ]Clause\b/i.test(scanBody) ||
    (isBsdRedist &&
      (/\bneither\s+the\s+name\s+of\b/i.test(scanBody) ||
        /\bnor\s+the\s+names\s+of\s+its\s+contributors\b/i.test(scanBody)));
  const isBsd2 =
    /\bBSD[- ]2[- ]Clause\b/i.test(scanBody) || (isBsdRedist && !isBsd3);
  if (isBsd3) detected.push("BSD-3-Clause");
  if (isBsd2) detected.push("BSD-2-Clause");

  const isUnlicense =
    /this\s+is\s+free\s+and\s+unencumbered\s+software\s+released\s+into\s+the\s+public\s+domain/i.test(
      scanBody
    ) ||
    /\bthe\s+unlicense\b/i.test(scanBody) ||
    /unlicense\.org/i.test(scanBody);
  if (isUnlicense) detected.push("Unlicense");

  const isCc0 =
    /\bcc0\s+1\.0\s+universal\b/i.test(scanBody) ||
    /creativecommons\.org\/publicdomain\/zero\/1\.0/i.test(scanBody) ||
    /\bCC0-1\.0\b/i.test(scanBody);
  if (isCc0) detected.push("CC0-1.0");

  const isZlib =
    /\bzlib\s+license\b/i.test(scanBody) ||
    (/this\s+software\s+is\s+provided\s+['"]as-is['"]/i.test(scanBody) &&
      /origin\s+of\s+this\s+software\s+must\s+not\s+be\s+misrepresented/i.test(scanBody));
  if (isZlib) detected.push("Zlib");

  const isBoost = /\bboost\s+software\s+license\s*[-–—]?\s*version\s+1\.0\b/i.test(scanBody);
  if (isBoost) detected.push("BSL-1.0");

  // 5. Check custom commercial restriction / component-scoping cues (on non-standard / mixed text)
  const commercialRestrictionNotes: string[] = [];
  for (const { re, note } of COMMERCIAL_RESTRICTION_PATTERNS) {
    if (re.test(text)) {
      commercialRestrictionNotes.push(note);
    }
  }

  return {
    detectedIds: dedupe(detected),
    spdxHeaderExpr,
    hasComponentScopingCue: COMPONENT_SCOPING_RE.test(text),
    hasCommercialRestrictionClause: commercialRestrictionNotes.length > 0,
    commercialRestrictionNotes: dedupe(commercialRestrictionNotes),
  };
}

function buildResultFromTextOnly(
  textDetection: TextDetectionResult,
  originalDeclaredSpdx: string | null
): LicenseAuditResult {
  const {
    detectedIds,
    spdxHeaderExpr,
    hasComponentScopingCue,
    hasCommercialRestrictionClause,
    commercialRestrictionNotes,
  } = textDetection;

  // If an explicit SPDX-License-Identifier header exists and text contains no stricter hidden license, use it
  if (spdxHeaderExpr) {
    const { ast } = parseSpdxExpression(spdxHeaderExpr);
    if (ast) {
      const evaluated = evalAst(ast);
      const headerCanonicals = new Set(
        evaluated.detectedIds.map((id) => lookupSingleLicense(id).profile?.canonicalId ?? id.toUpperCase())
      );
      const hasStricterUnlisted = detectedIds.some((id) => {
        const canonical = lookupSingleLicense(id).profile?.canonicalId ?? id.toUpperCase();
        if (headerCanonicals.has(canonical)) return false;
        const single = evalSingleNode(id);
        return AND_STRICTNESS_RANK[single.category] > AND_STRICTNESS_RANK[evaluated.category];
      });
      if (!hasStricterUnlisted && !(evaluated.category === "permissive" && hasCommercialRestrictionClause)) {
        const allDetected = dedupe([...evaluated.detectedIds, ...detectedIds]);
        const warnings = [...evaluated.warnings];
        if (originalDeclaredSpdx && isUnassertedSpdx(originalDeclaredSpdx)) {
          warnings.unshift(
            `Declared SPDX was "${originalDeclaredSpdx}", but license text declares "${spdxHeaderExpr}".`
          );
        }
        return {
          spdxId: spdxHeaderExpr,
          detectedIds: allDetected,
          category: evaluated.category,
          commercialFriendly: evaluated.commercialFriendly,
          score: evaluated.score,
          verdict: evaluated.verdict,
          summary: evaluated.summary,
          obligations: evaluated.obligations,
          warnings: dedupe(warnings),
          dualOrComponentScoped: evaluated.isCompound || hasComponentScopingCue,
        };
      }
    }
  }

  if (detectedIds.length === 0) {
    if (hasCommercialRestrictionClause) {
      return {
        spdxId: null,
        detectedIds: [],
        category: "source_available",
        commercialFriendly: false,
        score: CATEGORY_SCORE.source_available,
        verdict: "Custom Source-Available / Commercial Restriction Detected",
        summary:
          "No standard OSI SPDX license matched, and the license text contains explicit commercial or non-commercial restrictions.",
        obligations: [
          "Review the full custom license text carefully before any commercial or production deployment.",
        ],
        warnings: dedupe([
          ...(originalDeclaredSpdx && isUnassertedSpdx(originalDeclaredSpdx)
            ? [
                `Declared SPDX was "${originalDeclaredSpdx}", and license text contains custom commercial restrictions.`,
              ]
            : []),
          ...commercialRestrictionNotes,
        ]),
        dualOrComponentScoped: hasComponentScopingCue,
      };
    }

    return {
      spdxId: null,
      detectedIds: [],
      category: "unknown",
      commercialFriendly: false,
      score: CATEGORY_SCORE.unknown,
      verdict: "Custom / Unrecognized License Text",
      summary:
        "License text was provided but did not match a standard SPDX license template. Review the full file manually before commercial adoption.",
      obligations: [
        "Inspect the complete LICENSE text manually to confirm commercial usage and redistribution rights.",
      ],
      warnings: dedupe([
        originalDeclaredSpdx && isUnassertedSpdx(originalDeclaredSpdx)
          ? `Declared SPDX was "${originalDeclaredSpdx}" and license text did not match a recognized standard SPDX license.`
          : "Unrecognized custom license text; commercial rights cannot be automatically confirmed.",
      ]),
      dualOrComponentScoped: hasComponentScopingCue,
    };
  }

  if (detectedIds.length === 1) {
    const single = evalSingleNode(detectedIds[0]);
    const warnings = [...single.warnings];
    const obligations = [...single.obligations];
    let spdxId: string | null = single.chosenId;
    let category = single.category;
    let score = single.score;
    let commercialFriendly = single.commercialFriendly;
    let verdict = single.verdict;
    let summary = single.summary;
    let dualOrComponentScoped = hasComponentScopingCue;

    // Trap: permissive license text with additional commercial restrictions / enterprise carve-out
    if (category === "permissive" && hasCommercialRestrictionClause) {
      spdxId = single.chosenId ? `${single.chosenId} (Modified)` : null;
      category = "source_available";
      score = CATEGORY_SCORE.source_available;
      commercialFriendly = false;
      dualOrComponentScoped = true;
      verdict = `${single.chosenId} (Modified) · Source-Available / Commercial Restrictions`;
      summary = `License text references ${single.chosenId} but also contains additional commercial, multi-tenant, or edition restrictions. Do not treat this as standard permissive ${single.chosenId}.`;
      obligations.push(
        "Review all additional conditions, multi-tenant restrictions, and commercial licensing thresholds in the LICENSE file."
      );
      warnings.push(...commercialRestrictionNotes);
    }

    if (originalDeclaredSpdx && isUnassertedSpdx(originalDeclaredSpdx)) {
      if (category !== "permissive") {
        warnings.unshift(
          `Declared SPDX was "${originalDeclaredSpdx}", but license text matches ${spdxId ?? single.chosenId} (${category.replace("_", " ")}).`
        );
      } else {
        obligations.push(
          `Detected ${single.chosenId} from LICENSE text (declared SPDX was "${originalDeclaredSpdx}").`
        );
      }
    }

    return {
      spdxId,
      detectedIds: single.detectedIds,
      category,
      commercialFriendly,
      score,
      verdict,
      summary,
      obligations: dedupe(obligations),
      warnings: dedupe(warnings),
      dualOrComponentScoped,
    };
  }

  // Multiple licenses detected in text -> treat conservatively as compound AND (component-scoped)
  // unless the text explicitly says "dual-licensed under X or Y" without component scoping.
  const evaluated = evalAst(
    detectedIds
      .map((id): ExprNode => ({ type: "license", id }))
      .reduce((acc, cur) => ({ type: "and", left: acc, right: cur }))
  );

  const warnings = [...evaluated.warnings, ...commercialRestrictionNotes];
  if (originalDeclaredSpdx && isUnassertedSpdx(originalDeclaredSpdx)) {
    warnings.unshift(
      `Declared SPDX was "${originalDeclaredSpdx}", while license text references multiple licenses (${detectedIds.join(", ")}).`
    );
  }

  let category = evaluated.category;
  let score = evaluated.score;
  let commercialFriendly = evaluated.commercialFriendly;
  if (category === "permissive" && hasCommercialRestrictionClause) {
    category = "source_available";
    score = CATEGORY_SCORE.source_available;
    commercialFriendly = false;
  }

  return {
    spdxId: detectedIds.join(" AND "),
    detectedIds,
    category,
    commercialFriendly,
    score,
    verdict: evaluated.verdict,
    summary: evaluated.summary,
    obligations: evaluated.obligations,
    warnings: dedupe(warnings),
    dualOrComponentScoped: true,
  };
}

function applyReferencedLicenseScope(
  baseResult: LicenseAuditResult,
  rawText: string,
  referencedLicenses?: ReferencedLicenseInput[]
): LicenseAuditResult {
  const extractedPaths = extractReferencedLicensePaths(rawText);
  const inputByLower = new Map<string, ReferencedLicenseInput>();
  const allPaths: string[] = [];
  const seenLower = new Set<string>();

  const addPath = (p: string) => {
    const normalized = normalizeReferencedLicensePath(p);
    if (!normalized) return;
    const lower = normalized.toLowerCase();
    if (seenLower.has(lower)) return;
    seenLower.add(lower);
    allPaths.push(normalized);
  };

  for (const p of extractedPaths) {
    addPath(p);
  }
  if (Array.isArray(referencedLicenses)) {
    for (const ref of referencedLicenses) {
      if (!ref || typeof ref.path !== "string") continue;
      const normalized = normalizeReferencedLicensePath(ref.path);
      if (!normalized) continue;
      const lower = normalized.toLowerCase();
      inputByLower.set(lower, { ...ref, path: normalized });
      addPath(normalized);
    }
  }

  if (allPaths.length === 0) return baseResult;
  // Only adjust results that otherwise appear permissive (or single-license permissive core).
  if (baseResult.category !== "permissive") return baseResult;

  const baseId = baseResult.spdxId?.trim() || baseResult.detectedIds[0] || "Permissive";
  const restrictedRefs: Array<{ path: string; res: LicenseAuditResult }> = [];
  const copyleftRefs: Array<{ path: string; res: LicenseAuditResult; isStrong: boolean }> = [];
  const permissiveRefs: Array<{ path: string; res: LicenseAuditResult }> = [];
  const unresolvedPaths: string[] = [];

  for (const refPath of allPaths) {
    const refInput = inputByLower.get(refPath.toLowerCase());
    const refText = typeof refInput?.text === "string" ? refInput.text.trim() : "";
    const isFetched = Boolean(refText) && (refInput?.status === undefined || refInput.status === "fetched");
    if (!isFetched) {
      unresolvedPaths.push(refPath);
      continue;
    }

    const refDetection = detectLicensesFromText(refText);
    const refResult = buildResultFromTextOnly(refDetection, null);
    if (refResult.category === "permissive" && refResult.commercialFriendly && !refDetection.hasCommercialRestrictionClause) {
      permissiveRefs.push({ path: refPath, res: refResult });
    } else if (refResult.category === "copyleft") {
      copyleftRefs.push({ path: refPath, res: refResult, isStrong: true });
    } else if (refResult.category === "weak_copyleft") {
      copyleftRefs.push({ path: refPath, res: refResult, isStrong: false });
    } else {
      restrictedRefs.push({ path: refPath, res: refResult });
    }
  }

  if (restrictedRefs.length > 0 || copyleftRefs.length > 0) {
    const hasStrongCopyleft = copyleftRefs.some((c) => c.isStrong);
    const hasRestricted = restrictedRefs.length > 0;
    const score = hasRestricted || hasStrongCopyleft ? 11 : 15;
    const category: LicenseCategory = hasStrongCopyleft
      ? "copyleft"
      : hasRestricted
        ? "source_available"
        : "weak_copyleft";
    const affectedPaths = [
      ...restrictedRefs.map((r) => r.path),
      ...copyleftRefs.map((c) => c.path),
    ];
    const refNotes = [
      ...restrictedRefs.map(
        (r) =>
          `Scoped license file "${r.path}" introduces restricted/commercial terms (${r.res.verdict}).`
      ),
      ...copyleftRefs.map(
        (c) =>
          `Scoped license file "${c.path}" applies ${c.isStrong ? "strong" : "weak"} copyleft (${c.res.spdxId ?? c.res.verdict}).`
      ),
      ...unresolvedPaths.map(
        (p) => `Referenced in-repo license scope unresolved ("${p}"): file was not fetched.`
      ),
    ];
    const refDetectedIds = dedupe([
      ...baseResult.detectedIds,
      ...restrictedRefs.flatMap((r) => r.res.detectedIds),
      ...copyleftRefs.flatMap((c) => c.res.detectedIds),
    ]);

    return {
      spdxId: `${baseId} (Core) + ${affectedPaths.join(", ")}`,
      detectedIds: refDetectedIds,
      category,
      commercialFriendly: false,
      score,
      verdict: `Mixed / Component-Scoped (${baseId} Core + ${hasRestricted ? "Restricted" : hasStrongCopyleft ? "Copyleft" : "Weak Copyleft"} ${affectedPaths.join(", ")})`,
      summary: `Root license grants ${baseId} for the core codebase, but explicitly scopes in-repo path(s) to separate license file(s) (${affectedPaths.join(", ")}) carrying non-permissive or commercial/copyleft obligations. Do not treat the entire repository as unconditionally ${baseId}.`,
      obligations: dedupe([
        ...baseResult.obligations,
        `Inspect scoped license file(s) (${affectedPaths.join(", ")}) before using or redistributing those directories commercially.`,
        ...restrictedRefs.flatMap((r) => r.res.obligations),
        ...copyleftRefs.flatMap((c) => c.res.obligations),
      ]),
      warnings: dedupe([
        ...refNotes,
        ...restrictedRefs.flatMap((r) => r.res.warnings),
        ...copyleftRefs.flatMap((c) => c.res.warnings),
        ...baseResult.warnings,
      ]),
      dualOrComponentScoped: true,
    };
  }

  if (unresolvedPaths.length > 0) {
    return {
      spdxId: `${baseId} (Scoped; ${unresolvedPaths.join(", ")} unresolved)`,
      detectedIds: baseResult.detectedIds,
      category: "unknown",
      commercialFriendly: false,
      score: 11,
      verdict: `${baseId} (Scoped) · License Scope Unresolved (${unresolvedPaths.join(", ")})`,
      summary: `Root license references separate in-repo license file(s) (${unresolvedPaths.join(", ")}) that could not be fetched or resolved. Core terms appear to be ${baseId}, but repository-wide commercial permissiveness cannot be confirmed.`,
      obligations: dedupe([
        ...baseResult.obligations,
        `Inspect referenced license file(s) (${unresolvedPaths.join(", ")}) directly before commercial deployment.`,
      ]),
      warnings: dedupe([
        `Referenced in-repo license scope unresolved (${unresolvedPaths.join(", ")}): root LICENSE scopes subdirectories to separate license file(s) that were not fetched; do not treat the entire repository as unconditionally ${baseId}.`,
        ...baseResult.warnings,
      ]),
      dualOrComponentScoped: true,
    };
  }

  // All referenced secondary files were fetched and verified permissive.
  const hasDistinctPermissiveId = permissiveRefs.some(
    (p) => p.res.spdxId && baseResult.spdxId && p.res.spdxId !== baseResult.spdxId
  );
  return {
    ...baseResult,
    obligations: dedupe([
      ...baseResult.obligations,
      `Verified referenced secondary license file(s) (${permissiveRefs.map((p) => p.path).join(", ")}) are also permissive.`,
    ]),
    dualOrComponentScoped: baseResult.dualOrComponentScoped || hasDistinctPermissiveId,
  };
}

/**
 * Deterministic local SPDX license & LICENSE-text auditor (zero network calls).
 * Supports single SPDX IDs, compound expressions (`OR`, `AND`, `WITH`, parentheses),
 * full/snippet LICENSE text detection, and mismatch/trap inspection when both are supplied.
 */
export function auditSpdxLicense(input: {
  spdxId?: string | null;
  licenseText?: string | null;
  referencedLicenses?: ReferencedLicenseInput[];
}): LicenseAuditResult {
  const rawSpdx = typeof input.spdxId === "string" ? input.spdxId.trim() : "";
  const rawText = typeof input.licenseText === "string" ? input.licenseText.trim() : "";

  const hasAssertedSpdx = rawSpdx.length > 0 && !isUnassertedSpdx(rawSpdx);
  const hasText = rawText.length > 0;

  // Case 1: Neither asserted SPDX nor text
  if (!hasAssertedSpdx && !hasText) {
    const isSeeLicense = /^SEE\s+LICEN[CS]E\s+IN\b/i.test(rawSpdx);
    return {
      spdxId: null,
      detectedIds: [],
      category: "unknown",
      commercialFriendly: false,
      score: CATEGORY_SCORE.unknown,
      verdict: "Unknown / Unspecified License",
      summary: isSeeLicense
        ? `Manifest points to an external license reference ("${rawSpdx}") without inline license text.`
        : rawSpdx
          ? `License metadata is "${rawSpdx}" with no license text provided; commercial usage rights cannot be verified.`
          : "No SPDX license identifier or license text was provided.",
      obligations: [
        "Inspect the repository's LICENSE file directly before commercial use or redistribution.",
      ],
      warnings: [
        isSeeLicense
          ? `External license reference ("${rawSpdx}"): inspect the referenced license file directly.`
          : rawSpdx
            ? `Unasserted license metadata ("${rawSpdx}"): verify the actual LICENSE file before commercial adoption.`
            : "Missing license metadata: copyright defaults to all rights reserved until a license is confirmed.",
      ],
      dualOrComponentScoped: false,
    };
  }

  // Case 2: Only license text (or spdxId is NOASSERTION / NONE / OTHER / SEE LICENSE IN ...)
  if (!hasAssertedSpdx && hasText) {
    const textDetection = detectLicensesFromText(rawText);
    return applyReferencedLicenseScope(
      buildResultFromTextOnly(textDetection, rawSpdx || null),
      rawText,
      input.referencedLicenses
    );
  }

  // Case 3: Asserted spdxId (with optional licenseText cross-check for traps!)
  const parsedSpdx = parseSpdxExpression(rawSpdx);
  const spdxEval = parsedSpdx.limitExceeded
    ? buildLimitExceededEval()
    : parsedSpdx.ast
      ? evalAst(parsedSpdx.ast)
      : evalSingleNode(truncateDisplayId(rawSpdx));
  const normalizedSpdxId = parsedSpdx.limitExceeded
    ? null
    : spdxEval.isCompound
      ? truncateDisplayId(rawSpdx)
      : spdxEval.chosenId ?? truncateDisplayId(rawSpdx);

  if (!hasText) {
    return {
      spdxId: normalizedSpdxId,
      detectedIds: spdxEval.detectedIds,
      category: spdxEval.category,
      commercialFriendly: spdxEval.commercialFriendly,
      score: spdxEval.score,
      verdict: spdxEval.verdict,
      summary: spdxEval.summary,
      obligations: spdxEval.obligations,
      warnings: spdxEval.warnings,
      dualOrComponentScoped: spdxEval.isCompound,
    };
  }

  // Both asserted spdxId AND licenseText are present: cross-check licenseText for hidden traps!
  const textDetection = detectLicensesFromText(rawText);
  const textIds = textDetection.detectedIds;
  const spdxCanonicalSet = new Set(
    spdxEval.detectedIds.map((id) => lookupSingleLicense(id).profile?.canonicalId ?? id.toUpperCase())
  );

  // Find any licenses detected in text that are NOT already in spdxId and are MORE restrictive
  const stricterTextEvals = textIds
    .map((id) => ({ id, evalRes: evalSingleNode(id) }))
    .filter(({ id, evalRes }) => {
      const canonical = lookupSingleLicense(id).profile?.canonicalId ?? id.toUpperCase();
      if (spdxCanonicalSet.has(canonical)) return false;
      return AND_STRICTNESS_RANK[evalRes.category] > AND_STRICTNESS_RANK[spdxEval.category];
    });

  // Also check if spdxId itself was unrecognized/unknown but licenseText IS recognized
  if (spdxEval.category === "unknown" && textIds.length > 0) {
    const fromText = buildResultFromTextOnly(textDetection, rawSpdx);
    return {
      ...fromText,
      warnings: dedupe([
        `Declared SPDX "${rawSpdx}" was unrecognized; resolved from license text (${fromText.detectedIds.join(", ")}).`,
        ...fromText.warnings,
      ]),
    };
  }

  if (stricterTextEvals.length > 0) {
    const worstText = stricterTextEvals.reduce((worst, cur) =>
      AND_STRICTNESS_RANK[cur.evalRes.category] > AND_STRICTNESS_RANK[worst.evalRes.category]
        ? cur
        : worst
    );
    const allDetected = dedupe([...spdxEval.detectedIds, ...textIds]);
    const textAlsoConfirmsSpdx = textIds.some((id) => {
      const canonical = lookupSingleLicense(id).profile?.canonicalId ?? id.toUpperCase();
      return spdxCanonicalSet.has(canonical);
    });
    const isComponentScoped =
      textAlsoConfirmsSpdx || textDetection.hasComponentScopingCue || spdxEval.isCompound;

    const trapWarning = isComponentScoped
      ? `Component-scoped / mixed license trap: declared SPDX "${rawSpdx}", but license text also contains ${stricterTextEvals.map((x) => x.id).join(", ")} (${worstText.evalRes.category.replace("_", " ")}). Do not treat the entire repository as ${rawSpdx}.`
      : `License mismatch trap: declared SPDX "${rawSpdx}" conflicts with actual license text (${stricterTextEvals.map((x) => x.id).join(", ")}). Rely on the actual LICENSE file in the deployed revision.`;

    const mergedObligations = dedupe([
      ...spdxEval.obligations,
      ...stricterTextEvals.flatMap((x) => x.evalRes.obligations),
      "Verify which files, directories, or optional components fall under each license before commercial deployment.",
    ]);
    const mergedWarnings = dedupe([
      trapWarning,
      ...stricterTextEvals.flatMap((x) => x.evalRes.warnings),
      ...textDetection.commercialRestrictionNotes,
      ...spdxEval.warnings,
    ]);

    return {
      spdxId: isComponentScoped
        ? `${normalizedSpdxId} AND ${stricterTextEvals.map((x) => x.id).join(" AND ")}`
        : worstText.evalRes.chosenId ?? worstText.id,
      detectedIds: allDetected,
      category: worstText.evalRes.category,
      commercialFriendly: false,
      score: Math.min(spdxEval.score, worstText.evalRes.score),
      verdict: isComponentScoped
        ? `Component-Scoped Trap (${allDetected.join(" + ")}) · ${worstText.evalRes.category === "copyleft" ? "Copyleft Warning" : "Source-Available / Restricted"}`
        : `License Mismatch (${rawSpdx} vs ${worstText.id}) · ${worstText.evalRes.verdict}`,
      summary: isComponentScoped
        ? `Declared "${rawSpdx}", but the license text also includes ${stricterTextEvals.map((x) => x.id).join(", ")}. Commercial posture is governed by the stricter ${worstText.evalRes.category.replace("_", " ")} terms until component boundaries are verified.`
        : `Declared SPDX "${rawSpdx}" disagrees with the inspected license text (${worstText.id}). ${worstText.evalRes.summary}`,
      obligations: mergedObligations,
      warnings: mergedWarnings,
      dualOrComponentScoped: isComponentScoped,
    };
  }

  // Trap: permissive spdxId + custom commercial restriction / enterprise carve-out in text
  if (
    spdxEval.category === "permissive" &&
    textDetection.hasCommercialRestrictionClause
  ) {
    return {
      spdxId: `${normalizedSpdxId} (Modified)`,
      detectedIds: dedupe([...spdxEval.detectedIds, ...textIds]),
      category: "source_available",
      commercialFriendly: false,
      score: CATEGORY_SCORE.source_available,
      verdict: `${normalizedSpdxId} (Modified) · Source-Available / Commercial Restrictions`,
      summary: `Declared "${rawSpdx}", but the license text contains additional commercial, multi-tenant, or non-commercial restrictions that go beyond standard ${normalizedSpdxId} terms.`,
      obligations: dedupe([
        ...spdxEval.obligations,
        "Inspect the full LICENSE text for custom commercial thresholds, enterprise carve-outs, or non-commercial clauses.",
      ]),
      warnings: dedupe([
        `Additional restriction trap: declared SPDX "${rawSpdx}", but license text includes custom commercial restrictions.`,
        ...textDetection.commercialRestrictionNotes,
        ...spdxEval.warnings,
      ]),
      dualOrComponentScoped: true,
    };
  }

  // No conflict found; return SPDX evaluation enriched with any additional text IDs if applicable
  const allDetected = dedupe([...spdxEval.detectedIds, ...textIds]);
  return applyReferencedLicenseScope(
    {
      spdxId: normalizedSpdxId,
      detectedIds: allDetected,
      category: spdxEval.category,
      commercialFriendly: spdxEval.commercialFriendly,
      score: spdxEval.score,
      verdict: spdxEval.verdict,
      summary: spdxEval.summary,
      obligations: spdxEval.obligations,
      warnings: spdxEval.warnings,
      dualOrComponentScoped: spdxEval.isCompound || allDetected.length > 1,
    },
    rawText,
    input.referencedLicenses
  );
}

const CATEGORY_LABELS: Record<LicenseCategory, string> = {
  permissive: "Permissive Open Source",
  weak_copyleft: "Weak Copyleft",
  copyleft: "Strong / Network Copyleft",
  source_available: "Source-Available / Restricted (Non-OSI)",
  unknown: "Unknown / Unspecified",
};

export function formatLicenseAuditMarkdown(
  result: LicenseAuditResult,
  label?: string
): string {
  const heading = label ? `## SPDX License Audit: ${label}` : "## SPDX License Audit";
  const lines: string[] = [
    heading,
    "",
    `- **SPDX Identifier:** \`${result.spdxId ?? "Unknown / Unspecified"}\``,
    `- **Category:** ${CATEGORY_LABELS[result.category]} (\`${result.category}\`)`,
    `- **Commercial-Friendly (Permissive):** ${result.commercialFriendly ? "Yes" : "No"}`,
    `- **Commercial License Score:** ${result.score} / 20`,
    `- **Verdict:** ${result.verdict}`,
  ];

  if (result.detectedIds.length > 0) {
    lines.push(
      `- **Detected Identifiers:** ${result.detectedIds.map((id) => `\`${id}\``).join(", ")}`
    );
  }
  if (result.dualOrComponentScoped) {
    lines.push("- **Dual / Component-Scoped:** Yes");
  }

  lines.push("", "### Summary", result.summary);

  if (result.obligations.length > 0) {
    lines.push("", "### Key Obligations");
    for (const item of result.obligations) {
      lines.push(`- ${item}`);
    }
  }

  if (result.warnings.length > 0) {
    lines.push("", "### Warnings");
    for (const warning of result.warnings) {
      lines.push(`- ${warning}`);
    }
  }

  lines.push(
    "",
    "_Deterministic local SPDX analysis (zero network calls). Informational only — not legal advice._"
  );

  return lines.join("\n");
}
