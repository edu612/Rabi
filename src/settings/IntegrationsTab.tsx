import { AgentIntegrations } from "./AgentIntegrations";
import { t, useTranslation } from "../i18n";
import "./IntegrationsTab.css";

interface IntegrationsTabProps {
	agentAlertsEnabled: boolean;
	onToggleAgentAlerts: () => void;
}

export function IntegrationsTab({ agentAlertsEnabled, onToggleAgentAlerts }: IntegrationsTabProps) {
	useTranslation();
	return (
			<section className="integration-category" aria-labelledby="agent-integrations-title">
				<div className="integration-category-heading">
					<h2 id="agent-integrations-title">{t("integrations.agents")}</h2>
					<p>{t("integrations.agentsDescription")}</p>
				</div>
				<AgentIntegrations enabled={agentAlertsEnabled} onToggle={onToggleAgentAlerts} />
			</section>
	);
}
