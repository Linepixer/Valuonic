# Assets are shared by every user and their `type` drives the pricing source (Bitso vs IOL)
# and the portfolio categories, so they come from this catalog and never from user input.
SUPPORTED_ASSETS: dict[str, dict[str, str]] = {
    "USD": {"name": "Dólar Estadounidense", "type": "Fiat"},
    "SPY": {"name": "S&P 500 ETF", "type": "ETF"},
    "QQQ": {"name": "Invesco QQQ Trust", "type": "ETF"},
    "GLD": {"name": "SPDR Gold Shares", "type": "ETF"},
    "DIA": {"name": "SPDR Dow Jones Industrial Average ETF Trust", "type": "ETF"},
    "NVDA": {"name": "NVIDIA Corporation", "type": "Acción"},
    "KO": {"name": "The Coca-Cola Company", "type": "Acción"},
    "MELI": {"name": "MercadoLibre Inc.", "type": "Acción"},
    "AAPL": {"name": "Apple Inc.", "type": "Acción"},
    "AMD": {"name": "Advanced Micro Devices Inc.", "type": "Acción"},
    "MSFT": {"name": "Microsoft Corporation", "type": "Acción"},
    "META": {"name": "Meta Platforms Inc.", "type": "Acción"},
    "TSLA": {"name": "Tesla Inc.", "type": "Acción"},
    "GOOGL": {"name": "Alphabet Inc.", "type": "Acción"},
    "AMZN": {"name": "Amazon.com Inc.", "type": "Acción"},
    "BTC": {"name": "Bitcoin", "type": "Criptomoneda"},
    "XRP": {"name": "Ripple", "type": "Criptomoneda"},
    "USDT": {"name": "Tether", "type": "Criptomoneda"},
}


# CEDEARs per share of the underlying, given to an asset when it is created. From then on assets.current_ratio rules,
# since ratio changes registered in Admin update it, and Admin divides by it: a wrong one multiplies the holdings.
# Source: BYMA's list of tradable CEDEARs as of 22/12/2026, https://cajadevalores.com.ar/Servicios/Cedears
CEDEAR_RATIOS = {
    "SPY": 60, "QQQ": 20, "GLD": 50, "DIA": 20, "NVDA": 24, "KO": 5, "MELI": 120, "AAPL": 20, "AMD": 10, "MSFT": 30,
    "META": 24, "TSLA": 15, "GOOGL": 58, "AMZN": 144,
}

# BYMA tickers are capped at 5 characters, so a CEDEAR whose peso ticker already uses all 5 gets an abbreviated
# dollar (MEP) line instead of ticker + "D".
DOLLAR_LINE_TICKERS = {"GOOGL": "GOGLD"}


# Each kind of asset trades at its own dollar: banknotes at the blue, crypto at the crypto dollar and CEDEARs at the
# MEP. These assets are priced daily in both currencies, so ARS / USD gives that day's rate without storing it apart.
MEP_REFERENCE = "SPY"
DOLLAR_REFERENCES = {"Fiat": "USD", "Criptomoneda": "BTC"}


def normalize_ticker(ticker: str) -> str:
    return ticker.strip().upper()


def dollar_line_ticker(ticker: str) -> str:
    """BYMA ticker of a CEDEAR's dollar (MEP) line."""
    return DOLLAR_LINE_TICKERS.get(ticker, f"{ticker}D")


def dollar_reference_ticker(ticker: str) -> str:
    """Asset whose daily price gives the dollar rate to convert an operation on `ticker` with."""
    return DOLLAR_REFERENCES.get(SUPPORTED_ASSETS[ticker]["type"], MEP_REFERENCE)
