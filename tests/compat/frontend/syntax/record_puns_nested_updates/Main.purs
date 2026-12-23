module Main where

type Deep =
  { a :: { b :: Int, c :: { d :: String } }
  , "quoted-key" :: Boolean
  }

-- Record puns in expression and pattern
makePun :: Int -> String -> { x :: Int, y :: String }
makePun x y = { x, y }

readPun :: { x :: Int, y :: String } -> Int
readPun { x } = x

-- Nested record updates
updateDeep :: Deep -> Deep
updateDeep r = r { a { b = 99, c { d = "updated" } }, "quoted-key" = true }

-- Wildcard record accessor sections (`_.foo.bar`)
getD :: Deep -> String
getD = _.a.c.d

getQuoted :: Deep -> Boolean
getQuoted = _."quoted-key"

-- Wildcard record update section
setB :: Deep -> Deep
setB = _ { a { b = 7 } }
