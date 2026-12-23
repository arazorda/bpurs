module Main where

data RProxy :: Row Type -> Type
data RProxy r = RProxy

-- Stable duplicate ordering: (a :: Int, a :: String) != (a :: String, a :: Int)
badDupOrder :: RProxy (a :: Int, a :: String) -> RProxy (a :: String, a :: Int)
badDupOrder p = p
