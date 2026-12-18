import { action } from "@elgato/streamdeck";

import { KagiAction } from "./base";

/** Usage against the limit, with a tick where you should be by today. */
@action({ UUID: "com.ian.kagi-usage.usage" })
export class KagiUsageAction extends KagiAction {
	protected readonly kind = "usage";
}
