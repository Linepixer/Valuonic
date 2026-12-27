from pydantic import BaseModel
from typing import List
import uuid

class AssetBase(BaseModel):
    ticker: str
    name: str
    type: str
    currency: str
    current_ratio: float | None = 1.0

class AssetCreate(AssetBase):
    pass

class AssetResponse(AssetBase):
    id: uuid.UUID
    
    class Config:
        from_attributes = True

class AssetWithPriceResponse(AssetResponse):
    current_price_usd: float = 0.0
    current_price_ars: float = 0.0

class AssetHistoryPoint(BaseModel):
    date: str
    price_usd: float
    price_ars: float

class AssetSplit(BaseModel):
    date: str
    type: str
    ratio: float
    # CEDEARs per share after the change; None for a split of the share, which leaves it as it was.
    new_ratio: float | None = None

class AssetHistoryResponse(BaseModel):
    ticker: str
    name: str
    # Prices as they traded each day; `splits` tells where they stop being comparable.
    history: List[AssetHistoryPoint]
    splits: List[AssetSplit] = []
