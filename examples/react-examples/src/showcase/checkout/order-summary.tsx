import type { CheckoutData } from "@wizardkit/example-scenarios/scenarios/branching/checkout/types";
import { useWizardData } from "@wizardkit/react";
import { useId } from "react";
import { Card } from "@/components/ui/card";
import { OrderDetails } from "./order-details";
import { formatPrice, PRODUCT, priceOf } from "./wizard";

/**
 * The sidebar. It subscribes to the data alone (`useWizardData`), so it
 * follows every keystroke and ignores validation and loading changes.
 */
export function OrderSummary() {
	const { data } = useWizardData<CheckoutData>();
	const titleId = useId();
	const price = priceOf(data);

	return (
		<Card className="gap-4 p-6">
			<aside aria-labelledby={titleId} className="space-y-4">
				<h2 id={titleId} className="text-base font-semibold">
					Order summary
				</h2>
				<dl className="space-y-2 text-sm">
					<div className="flex justify-between gap-4">
						<dt>
							{PRODUCT.name} × {data.quantity ?? 0}
						</dt>
						<dd className="tabular-nums">{formatPrice(price.items)}</dd>
					</div>
					<div className="flex justify-between gap-4">
						<dt>Shipping</dt>
						<dd className="tabular-nums">
							{price.shipping === null
								? "—"
								: price.shipping === 0
									? "Free"
									: formatPrice(price.shipping)}
						</dd>
					</div>
					<div className="flex justify-between gap-4 border-t pt-2 font-semibold">
						<dt>Total</dt>
						<dd className="tabular-nums">{formatPrice(price.total)}</dd>
					</div>
				</dl>
				<OrderDetails data={data} />
			</aside>
		</Card>
	);
}
