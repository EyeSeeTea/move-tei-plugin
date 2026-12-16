import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// @dhis2/ui marks its elements with data-test, so the *ByTestId queries read that attribute.
configure({ testIdAttribute: "data-test" });

// Testing Library only unmounts rendered trees on its own when afterEach is a global, and Vitest runs without globals.
afterEach(cleanup);
