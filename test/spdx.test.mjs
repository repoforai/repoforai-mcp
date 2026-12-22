import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import {
  auditSpdxLicense,
  extractReferencedLicensePaths,
  formatLicenseAuditMarkdown,
} from "../dist/spdx.js";
import { scanLocalProject, formatLocalScanMarkdown } from "../dist/scanner.js";

test("auditSpdxLicense classifies permissive SPDX licenses with score 20", () => {
  const permissiveIds = [
    "MIT",
    "Apache-2.0",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "ISC",
    "Unlicense",
    "0BSD",
    "CC0-1.0",
    "Zlib",
    "PostgreSQL",
    "BSL-1.0",
  ];

  for (const id of permissiveIds) {
    const res = auditSpdxLicense({ spdxId: id });
    assert.equal(res.category, "permissive", `Expected ${id} to be permissive`);
    assert.equal(res.commercialFriendly, true, `Expected ${id} to be commercialFriendly`);
    assert.equal(res.score, 20, `Expected ${id} score to be 20`);
    assert.equal(res.dualOrComponentScoped, false);
    assert.equal(res.spdxId, id);
    assert.ok(res.detectedIds.includes(id));
    assert.equal(res.warnings.length, 0, `Expected zero warnings for ${id}`);
  }
});

test("auditSpdxLicense classifies weak copyleft licenses with score 15", () => {
  for (const id of ["MPL-2.0", "LGPL-2.1", "LGPL-3.0-or-later", "EPL-2.0"]) {
    const res = auditSpdxLicense({ spdxId: id });
    assert.equal(res.category, "weak_copyleft", `Expected ${id} to be weak_copyleft`);
    assert.equal(res.commercialFriendly, false);
    assert.equal(res.score, 15);
    assert.ok(res.obligations.length > 0);
    assert.ok(res.warnings.length > 0);
  }

  const classpath = auditSpdxLicense({ spdxId: "GPL-2.0-only WITH Classpath-exception-2.0" });
  assert.equal(classpath.category, "weak_copyleft");
  assert.equal(classpath.score, 15);
  assert.equal(classpath.commercialFriendly, false);
});

test("auditSpdxLicense classifies strong and network copyleft licenses with score 11", () => {
  for (const id of ["GPL-2.0", "GPL-3.0-only", "AGPL-3.0", "AGPL-3.0-or-later"]) {
    const res = auditSpdxLicense({ spdxId: id });
    assert.equal(res.category, "copyleft", `Expected ${id} to be copyleft`);
    assert.equal(res.commercialFriendly, false);
    assert.equal(res.score, 11);
    assert.ok(res.warnings.length > 0);
  }

  const agpl = auditSpdxLicense({ spdxId: "AGPL-3.0" });
  assert.match(agpl.warnings.join(" "), /network/i);
});

test("auditSpdxLicense classifies source-available and non-commercial licenses with score 6", () => {
  const cases = [
    "BSL-1.1",
    "BUSL-1.1",
    "SSPL-1.0",
    "Elastic-2.0",
    "Llama-Community",
    "CC-BY-NC-4.0",
    "FSL-1.1-MIT",
    "Fair-Source",
    "Sustainable-Use",
    "Apache-2.0 WITH Commons-Clause",
  ];

  for (const id of cases) {
    const res = auditSpdxLicense({ spdxId: id });
    assert.equal(res.category, "source_available", `Expected ${id} to be source_available`);
    assert.equal(res.commercialFriendly, false);
    assert.equal(res.score, 6);
    assert.ok(res.warnings.length > 0);
  }
});

test("auditSpdxLicense handles missing, NOASSERTION, and npm UNLICENSED distinctly from Unlicense", () => {
  const empty = auditSpdxLicense({});
  assert.equal(empty.category, "unknown");
  assert.equal(empty.spdxId, null);
  assert.equal(empty.score, 6);
  assert.equal(empty.commercialFriendly, false);

  const noAssertion = auditSpdxLicense({ spdxId: "NOASSERTION" });
  assert.equal(noAssertion.category, "unknown");
  assert.equal(noAssertion.spdxId, null);
  assert.equal(noAssertion.score, 6);
  assert.equal(noAssertion.commercialFriendly, false);

  const proprietary = auditSpdxLicense({ spdxId: "UNLICENSED" });
  assert.equal(proprietary.category, "unknown");
  assert.equal(proprietary.commercialFriendly, false);
  assert.equal(proprietary.score, 6);
  assert.match(proprietary.warnings.join(" "), /Proprietary|no open-source/i);

  const publicDomain = auditSpdxLicense({ spdxId: "Unlicense" });
  assert.equal(publicDomain.category, "permissive");
  assert.equal(publicDomain.commercialFriendly, true);
  assert.equal(publicDomain.score, 20);
});

test("auditSpdxLicense evaluates OR vs AND compound expressions and operator precedence", () => {
  const orPermissive = auditSpdxLicense({ spdxId: "MIT OR Apache-2.0" });
  assert.equal(orPermissive.category, "permissive");
  assert.equal(orPermissive.commercialFriendly, true);
  assert.equal(orPermissive.score, 20);
  assert.equal(orPermissive.dualOrComponentScoped, true);
  assert.deepEqual(orPermissive.detectedIds, ["MIT", "Apache-2.0"]);

  const orMixed = auditSpdxLicense({ spdxId: "Apache-2.0 OR GPL-3.0-only" });
  assert.equal(orMixed.category, "permissive");
  assert.equal(orMixed.commercialFriendly, true);
  assert.equal(orMixed.score, 20);
  assert.equal(orMixed.dualOrComponentScoped, true);

  const cargoSlash = auditSpdxLicense({ spdxId: "MIT/Apache-2.0" });
  assert.equal(cargoSlash.category, "permissive");
  assert.equal(cargoSlash.commercialFriendly, true);
  assert.equal(cargoSlash.score, 20);
  assert.equal(cargoSlash.dualOrComponentScoped, true);

  const threeWaySlash = auditSpdxLicense({ spdxId: "MIT/Apache-2.0/BSD-3-Clause" });
  assert.equal(threeWaySlash.category, "permissive");
  assert.equal(threeWaySlash.commercialFriendly, true);
  assert.equal(threeWaySlash.score, 20);
  assert.equal(threeWaySlash.dualOrComponentScoped, true);
  assert.deepEqual(threeWaySlash.detectedIds, ["MIT", "Apache-2.0", "BSD-3-Clause"]);

  const andCopyleft = auditSpdxLicense({ spdxId: "Apache-2.0 AND AGPL-3.0" });
  assert.equal(andCopyleft.category, "copyleft");
  assert.equal(andCopyleft.commercialFriendly, false);
  assert.equal(andCopyleft.score, 11);
  assert.equal(andCopyleft.dualOrComponentScoped, true);
  assert.deepEqual(andCopyleft.detectedIds, ["Apache-2.0", "AGPL-3.0"]);
  assert.match(andCopyleft.warnings.join(" "), /component-scoped|AGPL-3\.0/i);

  const nestedWeak = auditSpdxLicense({ spdxId: "(MIT OR Apache-2.0) AND MPL-2.0" });
  assert.equal(nestedWeak.category, "weak_copyleft");
  assert.equal(nestedWeak.commercialFriendly, false);
  assert.equal(nestedWeak.score, 15);
  assert.equal(nestedWeak.dualOrComponentScoped, true);

  const nestedSourceAvail = auditSpdxLicense({ spdxId: "(MIT OR Apache-2.0) AND BSL-1.1" });
  assert.equal(nestedSourceAvail.category, "source_available");
  assert.equal(nestedSourceAvail.commercialFriendly, false);
  assert.equal(nestedSourceAvail.score, 6);
  assert.equal(nestedSourceAvail.dualOrComponentScoped, true);
});

test("auditSpdxLicense safely handles deeply nested parentheses and pathological expressions without stack overflow", () => {
  const deepParens = `${"(".repeat(5000)}MIT${")".repeat(5000)}`;
  const deepRes = auditSpdxLicense({ spdxId: deepParens });
  assert.equal(deepRes.category, "unknown");
  assert.equal(deepRes.commercialFriendly, false);
  assert.equal(deepRes.score, 6);
  assert.equal(deepRes.spdxId, null);
  assert.match(deepRes.warnings.join(" "), /parser limits|nesting depth/i);

  const moderateOverDepth = `${"(".repeat(65)}MIT${")".repeat(65)}`;
  const overDepthRes = auditSpdxLicense({ spdxId: moderateOverDepth });
  assert.equal(overDepthRes.category, "unknown");
  assert.equal(overDepthRes.score, 6);

  const atDepthLimit = `${"(".repeat(64)}MIT${")".repeat(64)}`;
  const atLimitRes = auditSpdxLicense({ spdxId: atDepthLimit });
  assert.equal(atLimitRes.category, "permissive");
  assert.equal(atLimitRes.score, 20);

  const longFlatOr = `${"MIT OR ".repeat(500)}Apache-2.0`;
  const flatRes = auditSpdxLicense({ spdxId: longFlatOr });
  assert.equal(flatRes.category, "unknown");
  assert.equal(flatRes.score, 6);
  assert.match(flatRes.warnings.join(" "), /parser limits/i);

  const hostileHeader = auditSpdxLicense({
    licenseText: `SPDX-License-Identifier: ${"(".repeat(5000)}MIT${")".repeat(5000)}\nMIT License`,
  });
  assert.equal(hostileHeader.category, "permissive");
  assert.equal(hostileHeader.spdxId, "MIT");
});

test("auditSpdxLicense detects licenses from raw LICENSE text without false dual-license hits", () => {
  const mitText = `MIT License

Copyright (c) 2026 Example Contributors <hello@example.studio>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction.`;
  const mit = auditSpdxLicense({ licenseText: mitText });
  assert.equal(mit.spdxId, "MIT");
  assert.equal(mit.category, "permissive");
  assert.equal(mit.score, 20);
  assert.equal(mit.commercialFriendly, true);
  assert.equal(mit.dualOrComponentScoped, false);

  // Full AGPL-3.0 text legitimately mentions GNU General Public License version 3 in section 13
  const agplText = `GNU AFFERO GENERAL PUBLIC LICENSE
Version 3, 19 November 2007
13. Remote Network Interaction; Use with the GNU General Public License.
Notwithstanding any other provision of this License, you have permission to link or combine any covered work with a work licensed under version 3 of the GNU General Public License.`;
  const agpl = auditSpdxLicense({ licenseText: agplText });
  assert.equal(agpl.spdxId, "AGPL-3.0");
  assert.deepEqual(agpl.detectedIds, ["AGPL-3.0"]);
  assert.equal(agpl.category, "copyleft");
  assert.equal(agpl.score, 11);
  assert.equal(agpl.dualOrComponentScoped, false);

  // BSL-1.1 text legitimately mentions Change License: Apache-2.0
  const bslText = `Business Source License 1.1
Licensor: Example Labs
Change Date: 2029-01-01
Change License: Apache License, Version 2.0
Additional Use Grant: Non-production evaluation only.`;
  const bsl = auditSpdxLicense({ spdxId: "NOASSERTION", licenseText: bslText });
  assert.equal(bsl.spdxId, "BSL-1.1");
  assert.deepEqual(bsl.detectedIds, ["BSL-1.1"]);
  assert.equal(bsl.category, "source_available");
  assert.equal(bsl.commercialFriendly, false);
  assert.equal(bsl.score, 6);
  assert.equal(bsl.dualOrComponentScoped, false);
  assert.match(bsl.warnings.join(" "), /NOASSERTION/i);

  // FSL-1.1-MIT includes a trailing Future License section quoting MIT
  const fslText = `Functional Source License, Version 1.1, MIT Future License
We prohibit Competing Use prior to the conversion date.

## Future License
The MIT License (MIT)
Permission is hereby granted, free of charge, to any person obtaining a copy of this software.`;
  const fsl = auditSpdxLicense({ licenseText: fslText });
  assert.equal(fsl.spdxId, "FSL-1.1-MIT");
  assert.deepEqual(fsl.detectedIds, ["FSL-1.1-MIT"]);
  assert.equal(fsl.category, "source_available");
  assert.equal(fsl.score, 6);
  assert.equal(fsl.commercialFriendly, false);

  const sspl = auditSpdxLicense({
    licenseText: "Server Side Public License (SSPL) v1.0 - Section 13 Offering the Program as a Service.",
  });
  assert.equal(sspl.spdxId, "SSPL-1.0");
  assert.equal(sspl.category, "source_available");
  assert.equal(sspl.score, 6);

  const elastic = auditSpdxLicense({
    licenseText: "Elastic License 2.0 (ELv2): You may not provide the software to third parties as a managed service.",
  });
  assert.equal(elastic.spdxId, "Elastic-2.0");
  assert.equal(elastic.category, "source_available");

  const llama = auditSpdxLicense({
    licenseText: "LLAMA 3.1 COMMUNITY LICENSE AGREEMENT. Organizations exceeding 700 million monthly active users must request a license.",
  });
  assert.equal(llama.spdxId, "Llama-Community");
  assert.equal(llama.category, "source_available");

  const ccByNc = auditSpdxLicense({
    licenseText: "Licensed under Creative Commons Attribution-NonCommercial 4.0 International (CC-BY-NC-4.0).",
  });
  assert.equal(ccByNc.category, "source_available");
  assert.equal(ccByNc.commercialFriendly, false);

  const zeroBsd = auditSpdxLicense({
    licenseText:
      "Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted. THE SOFTWARE IS PROVIDED \"AS IS\".",
  });
  assert.equal(zeroBsd.spdxId, "0BSD");
  assert.equal(zeroBsd.category, "permissive");

  const isc = auditSpdxLicense({
    licenseText:
      "Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.",
  });
  assert.equal(isc.spdxId, "ISC");
  assert.equal(isc.category, "permissive");

  const apacheText = auditSpdxLicense({
    licenseText:
      "Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/LICENSE-2.0\nSection 5: Nothing herein shall supersede or modify the terms of any separate license agreement you may have executed with Licensor regarding such Contributions. You may add Your own copyright statement and may provide additional or different license terms and conditions for use; in no event shall any Contributor be liable for commercial damages.",
  });
  assert.equal(apacheText.spdxId, "Apache-2.0");
  assert.equal(apacheText.category, "permissive");
  assert.equal(apacheText.commercialFriendly, true);
  assert.equal(apacheText.dualOrComponentScoped, false);
  assert.equal(apacheText.warnings.length, 0);

  const bsd2Text = auditSpdxLicense({
    licenseText:
      "Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met: 1. Redistributions of source code must retain the above copyright notice.",
  });
  assert.equal(bsd2Text.spdxId, "BSD-2-Clause");
  assert.equal(bsd2Text.category, "permissive");

  const bsd3Text = auditSpdxLicense({
    licenseText:
      "Redistribution and use in source and binary forms, with or without modification, are permitted. Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products.",
  });
  assert.equal(bsd3Text.spdxId, "BSD-3-Clause");
  assert.equal(bsd3Text.category, "permissive");

  const unlicenseText = auditSpdxLicense({
    licenseText: "This is free and unencumbered software released into the public domain. For more information, please refer to <https://unlicense.org>",
  });
  assert.equal(unlicenseText.spdxId, "Unlicense");
  assert.equal(unlicenseText.category, "permissive");

  const cc0Text = auditSpdxLicense({
    licenseText: "CC0 1.0 Universal (CC0 1.0) Public Domain Dedication https://creativecommons.org/publicdomain/zero/1.0/",
  });
  assert.equal(cc0Text.spdxId, "CC0-1.0");
  assert.equal(cc0Text.category, "permissive");

  const mplText = auditSpdxLicense({
    licenseText: "Mozilla Public License Version 2.0",
  });
  assert.equal(mplText.spdxId, "MPL-2.0");
  assert.equal(mplText.category, "weak_copyleft");

  const lgpl21Text = auditSpdxLicense({
    licenseText: "GNU LESSER GENERAL PUBLIC LICENSE\nVersion 2.1, February 1999",
  });
  assert.equal(lgpl21Text.spdxId, "LGPL-2.1");
  assert.equal(lgpl21Text.category, "weak_copyleft");

  const lgpl3Text = auditSpdxLicense({
    licenseText: "GNU LESSER GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\nThis version of the GNU Lesser General Public License incorporates the terms and conditions of version 3 of the GNU General Public License, supplemented by the additional permissions on top of it.",
  });
  assert.equal(lgpl3Text.spdxId, "LGPL-3.0");
  assert.deepEqual(lgpl3Text.detectedIds, ["LGPL-3.0"]);
  assert.equal(lgpl3Text.category, "weak_copyleft");

  const epl2Text = auditSpdxLicense({
    licenseText: "Eclipse Public License - v 2.0",
  });
  assert.equal(epl2Text.spdxId, "EPL-2.0");
  assert.equal(epl2Text.category, "weak_copyleft");

  const gpl2Text = auditSpdxLicense({
    licenseText: "GNU GENERAL PUBLIC LICENSE\nVersion 2, June 1991",
  });
  assert.equal(gpl2Text.spdxId, "GPL-2.0");
  assert.equal(gpl2Text.category, "copyleft");

  const gpl3Text = auditSpdxLicense({
    licenseText:
      "GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\nNothing else grants you permission to propagate or modify any covered work. These actions infringe copyright if you do not accept this License, except for carrying out permissions explicitly granted herein.",
  });
  assert.equal(gpl3Text.spdxId, "GPL-3.0");
  assert.equal(gpl3Text.category, "copyleft");
  assert.equal(gpl3Text.dualOrComponentScoped, false);
});

test("auditSpdxLicense catches component-scoped AGPL & mismatch traps behind permissive SPDX", () => {
  const studioTrap = auditSpdxLicense({
    spdxId: "Apache-2.0",
    licenseText:
      "Core library is licensed under Apache License, Version 2.0. Optional Studio UI in studio/ is licensed under GNU Affero General Public License v3.0 (AGPL-3.0).",
  });
  assert.equal(studioTrap.category, "copyleft");
  assert.equal(studioTrap.commercialFriendly, false);
  assert.equal(studioTrap.score, 11);
  assert.equal(studioTrap.dualOrComponentScoped, true);
  assert.ok(studioTrap.detectedIds.includes("Apache-2.0"));
  assert.ok(studioTrap.detectedIds.includes("AGPL-3.0"));
  assert.match(studioTrap.warnings.join(" "), /Component-scoped|AGPL-3\.0/i);

  const noAssertionAgpl = auditSpdxLicense({
    spdxId: "NOASSERTION",
    licenseText: "GNU Affero General Public License version 3.0",
  });
  assert.equal(noAssertionAgpl.spdxId, "AGPL-3.0");
  assert.equal(noAssertionAgpl.category, "copyleft");
  assert.equal(noAssertionAgpl.score, 11);
  assert.match(noAssertionAgpl.warnings.join(" "), /NOASSERTION/i);

  const customThresholdTrap = auditSpdxLicense({
    spdxId: "Apache-2.0",
    licenseText:
      "Apache License, Version 2.0 with additional conditions: organizations exceeding 100 million monthly active users require a separate commercial license.",
  });
  assert.equal(customThresholdTrap.category, "source_available");
  assert.equal(customThresholdTrap.commercialFriendly, false);
  assert.equal(customThresholdTrap.score, 6);
  assert.equal(customThresholdTrap.dualOrComponentScoped, true);

  // Real-world modified Apache-2.0 trap (Dify-style multi-tenant & commercial license conditions behind NOASSERTION)
  const modifiedApacheTrap = auditSpdxLicense({
    spdxId: "NOASSERTION",
    licenseText: `Dify Open Source License

Dify is licensed under a modified version of the Apache License 2.0, with the following additional conditions:
http://www.apache.org/licenses/LICENSE-2.0

Should the conditions below be met, a commercial license must be obtained from the producer:
a. Multi-tenant service: Without explicit authorization, you may not use the Dify source code to operate a multi-tenant environment.
b. Logo and copyright information: In the process of using Dify's front-end, you may not remove or alter the logo or copyright information.`,
  });
  assert.equal(modifiedApacheTrap.spdxId, "Apache-2.0 (Modified)");
  assert.equal(modifiedApacheTrap.category, "source_available");
  assert.equal(modifiedApacheTrap.commercialFriendly, false);
  assert.equal(modifiedApacheTrap.score, 6);
  assert.equal(modifiedApacheTrap.dualOrComponentScoped, true);
  assert.ok(modifiedApacheTrap.detectedIds.includes("Apache-2.0"));
  assert.match(modifiedApacheTrap.warnings.join(" "), /NOASSERTION/i);
  assert.match(modifiedApacheTrap.warnings.join(" "), /commercial license|multi-tenant/i);
});

test("formatLicenseAuditMarkdown renders readable structured markdown", () => {
  const audit = auditSpdxLicense({ spdxId: "Apache-2.0 AND AGPL-3.0" });
  const md = formatLicenseAuditMarkdown(audit, "example/repo");
  assert.match(md, /## SPDX License Audit: example\/repo/);
  assert.match(md, /11 \/ 20/);
  assert.match(md, /AGPL-3\.0/);
  assert.match(md, /### Warnings/);
  assert.match(md, /not legal advice/i);
});

test("scanLocalProject scans LICENSE, package.json, node_modules, package-lock.json, pyproject.toml, Cargo.toml, go.mod", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "repoforai-scan-"));
  try {
    // Root LICENSE (MIT)
    await fs.writeFile(
      path.join(tmpDir, "LICENSE"),
      `MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.`
    );

    // package.json with mixed dependency types
    await fs.writeFile(
      path.join(tmpDir, "package.json"),
      JSON.stringify(
        {
          name: "fixture-app",
          version: "1.0.0",
          license: "MIT",
          dependencies: {
            "mit-lib": "^1.0.0",
            "mpl-lib": "^2.0.0",
            "agpl-lib": "^3.0.0",
            "bsl-trap-lib": "^1.0.0",
            "@acme/lock-only": "^1.2.0",
            "missing-meta-lib": "^0.5.0",
          },
          devDependencies: {
            "dev-only-tool": "^4.0.0",
          },
        },
        null,
        2
      )
    );

    // package-lock.json provides metadata for @acme/lock-only (not installed in node_modules)
    await fs.writeFile(
      path.join(tmpDir, "package-lock.json"),
      JSON.stringify(
        {
          name: "fixture-app",
          lockfileVersion: 3,
          packages: {
            "": { name: "fixture-app", license: "MIT" },
            "node_modules/@acme/lock-only": {
              version: "1.2.3",
              license: "Apache-2.0",
            },
          },
        },
        null,
        2
      )
    );

    // node_modules fixtures
    const writeNmPkg = async (pkgName, pkgJson, extraLicenseText) => {
      const dir = path.join(tmpDir, "node_modules", pkgName);
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, "package.json"), JSON.stringify(pkgJson));
      if (extraLicenseText) {
        await fs.writeFile(path.join(dir, "LICENSE"), extraLicenseText);
      }
    };

    await writeNmPkg("mit-lib", { name: "mit-lib", version: "1.0.4", license: "MIT" });
    await writeNmPkg("mpl-lib", { name: "mpl-lib", version: "2.1.0", license: "MPL-2.0" });
    await writeNmPkg("agpl-lib", { name: "agpl-lib", version: "3.0.1", license: "AGPL-3.0" });
    await writeNmPkg(
      "bsl-trap-lib",
      { name: "bsl-trap-lib", version: "1.0.0", license: "SEE LICENSE IN LICENSE" },
      "Business Source License 1.1\nChange License: Apache License, Version 2.0\nAdditional Use Grant: Non-production only."
    );
    await writeNmPkg("dev-only-tool", { name: "dev-only-tool", version: "4.2.0", license: "ISC" });

    // pyproject.toml fixture
    await fs.writeFile(
      path.join(tmpDir, "pyproject.toml"),
      `[project]
name = "fixture-py"
license = "MIT"
dependencies = [
  "pydantic>=2.5.0",
  "httpx[http2]>=0.27; python_version >= '3.10'",
]
`
    );

    // Cargo.toml fixture
    await fs.writeFile(
      path.join(tmpDir, "Cargo.toml"),
      `[package]
name = "fixture-rs"
license = "MIT OR Apache-2.0"

[dependencies]
serde = { version = "1.0", features = ["derive"] }
`
    );

    // go.mod fixture
    await fs.writeFile(
      path.join(tmpDir, "go.mod"),
      `module example.com/fixture

go 1.22

require (
	github.com/pkg/errors v0.9.1
)
`
    );

    const scanDefault = await scanLocalProject({ projectPath: tmpDir });
    assert.equal(scanDefault.projectLicenseFile, "LICENSE");
    assert.equal(scanDefault.projectLicense?.spdxId, "MIT");
    assert.equal(scanDefault.projectLicense?.category, "permissive");
    assert.ok(scanDefault.scannedFiles.includes("package.json"));
    assert.ok(scanDefault.scannedFiles.includes("package-lock.json"));
    assert.ok(scanDefault.scannedFiles.includes("pyproject.toml"));
    assert.ok(scanDefault.scannedFiles.includes("Cargo.toml"));
    assert.ok(scanDefault.scannedFiles.includes("go.mod"));

    // 6 npm prod deps + 2 pypi + 1 cargo + 1 go = 10 (dev-only-tool excluded by default)
    assert.equal(scanDefault.summary.total, 10);
    assert.equal(scanDefault.summary.commercialFriendly, 2); // mit-lib + @acme/lock-only
    assert.equal(scanDefault.summary.weakCopyleft, 1); // mpl-lib
    assert.equal(scanDefault.summary.copyleft, 1); // agpl-lib
    assert.equal(scanDefault.summary.sourceAvailable, 1); // bsl-trap-lib
    assert.equal(scanDefault.summary.unknown, 5); // missing-meta-lib + pydantic + httpx + serde + errors

    const byName = new Map(scanDefault.dependencies.map((d) => [d.name, d]));
    assert.equal(byName.get("mit-lib")?.version, "1.0.4");
    assert.equal(byName.get("@acme/lock-only")?.license.spdxId, "Apache-2.0");
    assert.equal(byName.get("@acme/lock-only")?.sourceFile, "package-lock.json");
    assert.equal(byName.get("bsl-trap-lib")?.license.spdxId, "BSL-1.1");
    assert.equal(byName.get("bsl-trap-lib")?.license.category, "source_available");
    assert.equal(byName.get("missing-meta-lib")?.license.category, "unknown");
    assert.match(byName.get("missing-meta-lib")?.license.summary ?? "", /not fabricated/i);
    assert.equal(byName.get("pydantic")?.ecosystem, "pypi");
    assert.equal(byName.get("pydantic")?.license.category, "unknown");
    assert.equal(byName.get("httpx")?.ecosystem, "pypi");
    assert.equal(byName.get("serde")?.ecosystem, "cargo");
    assert.equal(byName.get("github.com/pkg/errors")?.ecosystem, "go");
    assert.equal(byName.has("dev-only-tool"), false);

    // Markdown report contains summary & risk ordering
    const md = formatLocalScanMarkdown(scanDefault);
    assert.match(md, /# Local Project License & Dependency Audit/);
    assert.match(md, /bsl-trap-lib/);
    assert.match(md, /agpl-lib/);
    assert.match(md, /never fabricated/i);
    assert.ok(
      md.indexOf("bsl-trap-lib") < md.indexOf("mit-lib"),
      "Expected source-available risk to sort before permissive deps"
    );

    // With includeDevDependencies: true
    const scanWithDev = await scanLocalProject({
      projectPath: tmpDir,
      includeDevDependencies: true,
    });
    assert.equal(scanWithDev.summary.total, 11);
    assert.equal(scanWithDev.summary.commercialFriendly, 3); // includes dev-only-tool (ISC)

    // With maxDependencies cap
    const scanCapped = await scanLocalProject({
      projectPath: tmpDir,
      maxDependencies: 3,
    });
    assert.equal(scanCapped.dependencies.length, 3);
    assert.match(scanCapped.warnings.join(" "), /capped at 3/i);

    // Requesting > 500 clamps cleanly to hard cap of 500
    const scanClamped = await scanLocalProject({
      projectPath: tmpDir,
      maxDependencies: 999,
    });
    assert.match(scanClamped.warnings.join(" "), /clamped to 500/i);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("scanLocalProject rejects invalid paths and blocks symlink escapes and traversal names", async () => {
  await assert.rejects(
    () => scanLocalProject({ projectPath: path.join(os.tmpdir(), "nonexistent-repoforai-dir-xyz") }),
    /does not exist/i
  );

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "repoforai-sec-"));
  const outsideSecret = path.join(os.tmpdir(), `repoforai-outside-${Date.now()}.txt`);
  try {
    await fs.writeFile(outsideSecret, "Business Source License 1.1\nSECRET OUTSIDE FILE");

    // Passing a file instead of a directory must fail cleanly
    await assert.rejects(
      () => scanLocalProject({ projectPath: outsideSecret }),
      /not a directory/i
    );

    // Symlink LICENSE pointing outside project root MUST be rejected
    await fs.symlink(outsideSecret, path.join(tmpRoot, "LICENSE"));

    // package.json with traversal dep name + symlinked node_modules package escaping root
    await fs.writeFile(
      path.join(tmpRoot, "package.json"),
      JSON.stringify({
        name: "sec-test",
        dependencies: {
          "../../etc": "1.0.0",
          "escaped-pkg": "1.0.0",
        },
      })
    );
    await fs.mkdir(path.join(tmpRoot, "node_modules", "escaped-pkg"), { recursive: true });
    await fs.symlink(
      outsideSecret,
      path.join(tmpRoot, "node_modules", "escaped-pkg", "package.json")
    );

    const res = await scanLocalProject({ projectPath: tmpRoot });
    // Must NOT have read the outside secret LICENSE file
    assert.equal(res.projectLicense, null);
    assert.equal(res.projectLicenseFile, null);
    assert.match(res.warnings.join(" "), /symlink escaping project root/i);
    assert.match(res.warnings.join(" "), /unsafe npm dependency name/i);

    const escapedDep = res.dependencies.find((d) => d.name === "escaped-pkg");
    assert.ok(escapedDep);
    assert.equal(escapedDep.license.category, "unknown");
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
    await fs.rm(outsideSecret, { force: true });
  }
});

test("extractReferencedLicensePaths and auditSpdxLicense handle explicit secondary LICENSE references (#228)", () => {
  const mitOnly =
    "MIT License\n\nCopyright (c) 2026 Example\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software, to deal in the Software without restriction.";
  assert.deepEqual(extractReferencedLicensePaths(mitOnly), []);
  const pureMitAudit = auditSpdxLicense({ spdxId: "NOASSERTION", licenseText: mitOnly });
  assert.equal(pureMitAudit.spdxId, "MIT");
  assert.equal(pureMitAudit.commercialFriendly, true);
  assert.equal(pureMitAudit.dualOrComponentScoped, false);
  assert.equal(pureMitAudit.score, 20);
  assert.equal(pureMitAudit.warnings.length, 0);

  // Scoped ee/LICENSE without fetched text -> scope unresolved (never unconditional MIT 20/20)
  const rootWithEe = `${mitOnly}\nAll content under the "ee/" directory is licensed under "ee/LICENSE".`;
  assert.deepEqual(extractReferencedLicensePaths(rootWithEe), ["ee/LICENSE"]);
  const unresolvedAudit = auditSpdxLicense({ spdxId: "NOASSERTION", licenseText: rootWithEe });
  assert.equal(unresolvedAudit.commercialFriendly, false);
  assert.equal(unresolvedAudit.dualOrComponentScoped, true);
  assert.equal(unresolvedAudit.score, 11);
  assert.ok(unresolvedAudit.warnings.some((w) => /scope unresolved/i.test(w) && w.includes("ee/LICENSE")));

  // Scoped secondary LICENSE that is permissive -> NOT downgraded!
  const rootWithPermissiveSub = `${mitOnly}\nPortions under "subpkg/" are licensed under "subpkg/LICENSE".`;
  const apacheText =
    "Apache License\nVersion 2.0, January 2004\nhttp://www.apache.org/licenses/LICENSE-2.0";
  const permissiveSubAudit = auditSpdxLicense({
    spdxId: "NOASSERTION",
    licenseText: rootWithPermissiveSub,
    referencedLicenses: [{ path: "subpkg/LICENSE", text: apacheText, status: "fetched" }],
  });
  assert.equal(permissiveSubAudit.category, "permissive");
  assert.equal(permissiveSubAudit.commercialFriendly, true);
  assert.equal(permissiveSubAudit.score, 20);

  // Unsafe traversal paths or external URLs are rejected
  assert.deepEqual(
    extractReferencedLicensePaths(
      'See "../secret/LICENSE" and "https://example.com/ee/LICENSE" for enterprise terms.'
    ),
    []
  );
  // Root self-filename without directory is not extracted as secondary
  assert.deepEqual(extractReferencedLicensePaths('See "LICENSE" and "LICENSE.md" for details.'), []);
  // Generic third-party prose without an explicit repo path is ignored
  assert.deepEqual(
    extractReferencedLicensePaths("Third-party components are licensed under their own respective licenses."),
    []
  );
  // Secondary root enterprise file (e.g. LICENSE-EE) IS extracted
  assert.deepEqual(
    extractReferencedLicensePaths("Portions in ee/ directories are governed by LICENSE-EE."),
    ["LICENSE-EE"]
  );
});
