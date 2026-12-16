from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import User, get_current_user
from app.database import get_db
from app.models.report_request import ReportRequest
from app.schemas.nl_report import FilteredReportRequest, NaturalLanguageReportRequest, NaturalLanguageReportResponse
from app.services.audit_service import write_entry
from app.services.report_agent_service import ReportParseError, choose_chart_type, parse_nl_request, render_chart, run_structured_query
from app.core.authorization import AuthorizationService

router = APIRouter(prefix="/reports", tags=["Natural Language Reports"])


def _persist_attempt(db: Session, current_user: User, payload: NaturalLanguageReportRequest, filters: dict, chart_type: str, action_type: str, detail: str) -> ReportRequest:
    record = ReportRequest(
        actor_user_id=current_user.id,
        nl_query=payload.nl_query,
        resolved_filters=filters,
        chart_type=chart_type,
    )
    db.add(record)
    db.flush()
    write_entry(
        db,
        actor_user_id=current_user.id,
        action_type=action_type,
        target_entity=f"report_request:{record.id}",
        rationale=f"nl_query={payload.nl_query}; resolved_filters={filters}; {detail}",
    )
    return record


from app.core.rate_limit import limiter
from fastapi import Request

@router.post("/generate", response_model=NaturalLanguageReportResponse)
@limiter.limit("5/minute")
def generate_report_endpoint(
    request: Request,
    payload: NaturalLanguageReportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    try:
        from app.services.nl_report_service import generate_report
        
        result = generate_report(db, payload.nl_query, current_user)
        filters = result["filters"]
        chart_type = result["chart_type"]
        
        _persist_attempt(db, current_user, payload, filters, chart_type, "agent_report_generated", "Report generated successfully.")
        return {
            "chart": result["chart"], 
            "resolved_filters": filters, 
            "chart_type": chart_type, 
            "data": result["data"],
            "query_plan": result["query_plan"]
        }
    except ReportParseError as exc:
        _persist_attempt(db, current_user, payload, {}, "error", "agent_report_failed", str(exc))
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        _persist_attempt(db, current_user, payload, {}, "error", "agent_report_failed", "Report generation failed.")
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Unable to generate the report.") from exc


@router.post("/run", response_model=NaturalLanguageReportResponse)
@limiter.limit("20/minute")
def run_filtered_report_endpoint(
    request: Request,
    payload: FilteredReportRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Re-run a report from explicit filters (after a person edited the resolved plan).
    Same validation and access scoping as /generate; no language model is involved."""
    from app.services.nl_report_service import ReportParseError as ServiceParseError, run_filtered_report
    try:
        result = run_filtered_report(db, payload.filters, payload.group_by, current_user)
    except (ReportParseError, ServiceParseError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    record = ReportRequest(actor_user_id=current_user.id, nl_query="(edited filters)", resolved_filters=result["filters"], chart_type=result["chart_type"])
    db.add(record)
    db.flush()
    write_entry(
        db,
        actor_user_id=current_user.id,
        action_type="agent_report_generated",
        target_entity=f"report_request:{record.id}",
        rationale=f"Report run from edited filters: {result['filters']}",
    )
    db.commit()
    return {
        "chart": result["chart"],
        "resolved_filters": result["filters"],
        "chart_type": result["chart_type"],
        "data": result["data"],
        "query_plan": result["query_plan"],
    }
