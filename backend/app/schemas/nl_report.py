from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class NaturalLanguageReportRequest(BaseModel):
    nl_query: str = Field(min_length=1, max_length=1000)


class FilteredReportRequest(BaseModel):
    """The filters a language request resolved to, as edited by a person; no model is called."""
    filters: Dict[str, Any] = Field(default_factory=dict)
    group_by: Optional[str] = None


class NaturalLanguageReportResponse(BaseModel):
    chart: Dict[str, Any]
    resolved_filters: Dict[str, Any]
    chart_type: str
    data: List[Dict[str, Any]]
    query_plan: Optional[Dict[str, Any]] = None
