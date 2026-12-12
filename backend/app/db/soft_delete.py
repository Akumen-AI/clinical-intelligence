"""Global soft-delete filter for documents.

Every ORM SELECT that touches ``Document`` (directly or through a join) automatically
gets ``documents.deleted_at IS NULL``. Code that genuinely needs deleted rows (retention
tooling, the delete endpoint itself) opts out per query::

    db.query(Document).execution_options(include_deleted=True)
"""
from sqlalchemy import event
from sqlalchemy.orm import ORMExecuteState, Session, with_loader_criteria


def install() -> None:
    from app.models.document import Document

    if getattr(install, "_installed", False):
        return

    @event.listens_for(Session, "do_orm_execute")
    def _exclude_deleted_documents(execute_state: ORMExecuteState) -> None:
        if (
            execute_state.is_select
            and not execute_state.is_column_load
            and not execute_state.is_relationship_load
            and not execute_state.execution_options.get("include_deleted", False)
        ):
            execute_state.statement = execute_state.statement.options(
                with_loader_criteria(Document, lambda cls: cls.deleted_at.is_(None), include_aliases=True)
            )

    install._installed = True
