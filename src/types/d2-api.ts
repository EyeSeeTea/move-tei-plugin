import { D2Api } from "@eyeseetea/d2-api/2.42";
import { getMockApiFromClass } from "@eyeseetea/d2-api/testing";

export { D2Api };

// The xhr backend is mandatory in the browser: d2-api's default fetch backend decodes responses
// with Node APIs and throws "Buffer is not defined" in the bundle Vite produces.
export const createD2Api = (baseUrl: string): D2Api => new D2Api({ baseUrl, backend: "xhr" });

// The mock adapter hooks axios, which is the xhr backend, the same one createD2Api uses.
class MockD2Api extends D2Api {
    constructor() {
        super({ backend: "xhr" });
    }
}

export const getMockApi = getMockApiFromClass(MockD2Api);
