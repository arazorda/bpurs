module Main where

class C i o | i -> o where
  c :: i -> o

instance C Int String where
  c _ = "committed-on-Int"

ok :: String
ok = c 42
