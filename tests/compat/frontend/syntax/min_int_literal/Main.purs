module Main where

data Proxy :: forall k. k -> Type
data Proxy a = Proxy

-- Exact Int32 minimum (-2147483648) is valid in pattern literals and type-level Ints
maxIntExpr :: Int
maxIntExpr = 2147483647

matchMinInt :: Int -> String
matchMinInt (-2147483648) = "min"
matchMinInt 2147483647 = "max"
matchMinInt _ = "other"

typeNegInt :: Proxy (-2147483648)
typeNegInt = Proxy

typeNegSmall :: Proxy (-42)
typeNegSmall = Proxy
